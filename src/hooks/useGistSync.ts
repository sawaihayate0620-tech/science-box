/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  GistBackupPayload,
  GistSyncLogEntry,
  PROBLEMS_PER_FILE,
  getStoredGistToken,
  setStoredGistToken,
  clearStoredGistToken,
  getStoredGistId,
  setStoredGistId,
  clearStoredGistId,
  getGistAutoSyncEnabled,
  setGistAutoSyncEnabled,
  getStoredGistUsername,
  getStoredGistAvatar,
  validateGistToken,
  findExistingScienceGist,
  createOrUpdateMultiFileGist,
  fetchScienceGist,
  fetchGistMetadata,
  mergeGistPayloadIntoLocal,
  GIST_LAST_SYNCED_STORAGE_KEY,
  computePayloadSignature,
  getStoredSyncSignature,
  setStoredSyncSignature,
  clearStoredFileHashes,
  type GistTimingFn,
} from '../lib/githubGistSync';
import { MathProblem, ProblemFolder, CrossProblemNote, TriggerCard, SolutionTheme, CorrectionRecord } from '../types';
import { SubconsciousMemo } from './useSubconsciousMemos';
import type { StuckEvent } from '../lib/stuckEvents';
import type { MistakeRecord } from '../lib/mistakeRecords';
import type { SelectedMistake } from '../lib/selectedMistakes';
import type { SideMemo } from '../lib/sideMemos';
import type { MistakePatternDoc } from '../lib/mistakePatterns';
import type { MusePatrolDoc } from '../lib/musePatrol';
import type { StuckMemoDoc } from '../lib/stuckMemos';
import type { OwnReviewDoc } from '../lib/ownReview';
import type { AgentInboxDoc, AgentTasksDoc } from '../lib/agentInbox';
import type { ExerciseReservationDoc } from '../lib/exerciseReservations';
import type { MistakeJudgment } from '../lib/mistakeJudgments';
import type { ExerciseSyncDoc } from '../lib/exerciseSessions';
import { getStoredAiPromptData, saveStoredAiPromptData } from '../lib/externalAiPromptUtils';
import {
  getSyncBackend,
  setSyncBackend,
  getStoredCfSyncKey,
  setStoredCfSyncKey,
  setStoredCfRevision,
  fetchCfMeta,
  uploadToCloudflare,
  fetchFromCloudflare,
  checkCloudflareIntegrity,
  repairCloudflareFiles,
  clearCfFileHashes,
  CfSyncError,
  type SyncBackend,
  type CfMeta,
  type CfIntegrityCheckResult,
} from '../lib/cloudflareSync';
import {
  decideAutoPull,
  decideAutoPushRecovery,
  shouldSkipAutoPush,
  isAutoPullBlockedByDom,
  isExerciseTimerRunning,
  AUTO_PULL_INTERVAL_MS,
  AUTO_PULL_COOLDOWN_MS,
  AUTO_PULL_PENDING_RETRY_MS,
} from '../lib/autoPull';
import { createAutoSyncDebouncer, type AutoSyncDebouncer } from '../lib/autoSyncDebounce';
import { applyMergedAndUpload, applyMergedPayload } from '../lib/smartMergeApply';
import { decideAutoPushAfterPull, type PullBaseline } from '../lib/autoPushGuard';
import { parseProblemTombstone } from '../lib/deletedIds';

export type GistSyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'conflict'
  | 'update_available'
  | 'error';

/** 計測ログの時間表記（v133）: 0.1秒未満はms、それ以外は秒（小数1桁） */
export function formatSyncTimingMs(ms: number): string {
  if (ms < 100) return `${Math.max(0, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}秒`;
}

export interface UseGistSyncOptions {
  problems: MathProblem[];
  folders: ProblemFolder[];
  crossNotes: CrossProblemNote[];
  triggerCards: TriggerCard[];
  solutionThemes: SolutionTheme[];
  subconsciousMemos?: SubconsciousMemo[];
  correctionRecords?: CorrectionRecord[];
  tabOrder?: string[];
  hiddenTabs?: string[];
  bottomBarTabs?: string[];
  tabOrderUpdatedAt?: string;
  reviewNewLimit?: number;
  stuckEvents?: StuckEvent[];
  mistakeRecords?: MistakeRecord[];
  selectedMistakes?: SelectedMistake[];
  sideMemos?: SideMemo[];
  mistakePatterns?: MistakePatternDoc | null;
  musePatrol?: MusePatrolDoc | null;
  stuckMemos?: StuckMemoDoc | null;
  ownReview?: OwnReviewDoc | null;
  exerciseReservations?: ExerciseReservationDoc | null;
  agentInbox?: AgentInboxDoc | null;
  agentTasks?: AgentTasksDoc | null;
  mistakeJudgments?: MistakeJudgment[];
  exerciseSessions?: ExerciseSyncDoc | null;
  tags: string[];
  sources?: string[];
  isInitialized: boolean;
  // 合体結果の適用。false を返したら適用されていない（手動受信の
  // 操作前バックアップ失敗など）ので、受信済みとして扱ってはいけない。
  // 適用側で再合体した場合は、実際に適用したペイロードを返すこと（v407）。
  // 送信・署名・統計はその内容を基準にする。
  onMergeCloudData: (
    payload: GistBackupPayload,
    options?: { auto?: boolean }
  ) => Promise<GistBackupPayload | boolean> | GistBackupPayload | boolean;
  onNotify?: (message: string, type: 'info' | 'success' | 'warn' | 'error') => void;
}

export function useGistSync({
  problems,
  folders,
  crossNotes,
  triggerCards,
  solutionThemes,
  subconsciousMemos = [],
  correctionRecords = [],
  tabOrder = [],
  hiddenTabs = [],
  bottomBarTabs = [],
  tabOrderUpdatedAt = '',
  reviewNewLimit,
  stuckEvents = [],
  mistakeRecords = [],
  selectedMistakes = [],
  sideMemos = [],
  mistakePatterns = null,
  musePatrol = null,
  stuckMemos = null,
  ownReview = null,
  exerciseReservations = null,
  agentInbox = null,
  agentTasks = null,
  mistakeJudgments = [],
  exerciseSessions = null,
  tags,
  sources = [],
  isInitialized,
  onMergeCloudData,
  onNotify,
}: UseGistSyncOptions) {
  const [token, setToken] = useState<string | null>(getStoredGistToken);
  const [gistId, setGistId] = useState<string | null>(getStoredGistId);
  // 同期先（v135）: 'gist' が従来どおり。'cloudflare' は自前 Worker + KV。
  const [syncBackend, setSyncBackendState] = useState<SyncBackend>(getSyncBackend);
  const [cfKey, setCfKey] = useState<string | null>(getStoredCfSyncKey);
  const [username, setUsername] = useState<string | null>(getStoredGistUsername);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(getStoredGistAvatar);
  const [syncStatus, setSyncStatus] = useState<GistSyncStatus>('idle');
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);
  const [syncLogs, setSyncLogs] = useState<GistSyncLogEntry[]>([]);
  const [autoSyncEnabled, setAutoSyncState] = useState<boolean>(getGistAutoSyncEnabled);
  const [hasCloudUpdate, setHasCloudUpdate] = useState<boolean>(false);
  const [totalParts, setTotalParts] = useState<number>(() =>
    Math.max(1, Math.ceil(problems.length / PROBLEMS_PER_FILE))
  );

  const [cloudStats, setCloudStats] = useState<{
    problemsCount: number;
    crossNotesCount: number;
    solutionThemesCount: number;
  }>({
    problemsCount: problems.length,
    crossNotesCount: crossNotes.length,
    solutionThemesCount: solutionThemes.length,
  });

  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(() => {
    try {
      const stored = localStorage.getItem(GIST_LAST_SYNCED_STORAGE_KEY);
      return stored ? new Date(stored) : null;
    } catch {
      return null;
    }
  });

  const lastSyncedAtRef = useRef<Date | null>(lastSyncedAt);
  useEffect(() => {
    lastSyncedAtRef.current = lastSyncedAt;
  }, [lastSyncedAt]);

  // Update total parts whenever problems count changes
  useEffect(() => {
    setTotalParts(Math.max(1, Math.ceil(problems.length / PROBLEMS_PER_FILE)));
  }, [problems.length]);

  // Keep references to latest local datasets to avoid stale closures in callbacks and debounce
  const latestDataRef = useRef({
    problems,
    folders,
    crossNotes,
    triggerCards,
    solutionThemes,
    subconsciousMemos,
    correctionRecords,
    tabOrder,
    hiddenTabs,
    bottomBarTabs,
    tabOrderUpdatedAt,
    reviewNewLimit,
    stuckEvents,
    mistakeRecords,
    selectedMistakes,
    sideMemos,
    mistakePatterns,
    musePatrol,
    stuckMemos,
    ownReview,
    exerciseReservations,
    agentInbox,
    agentTasks,
    mistakeJudgments,
    exerciseSessions,
    tags,
    sources,
  });

  // Always keep latest data synchronously updated in render
  latestDataRef.current = {
    problems,
    folders,
    crossNotes,
    triggerCards,
    solutionThemes,
    subconsciousMemos,
    correctionRecords,
    tabOrder,
    hiddenTabs,
    bottomBarTabs,
    tabOrderUpdatedAt,
    reviewNewLimit,
    stuckEvents,
    mistakeRecords,
    selectedMistakes,
    sideMemos,
    mistakePatterns,
    musePatrol,
    stuckMemos,
    ownReview,
    exerciseReservations,
    agentInbox,
    agentTasks,
    mistakeJudgments,
    exerciseSessions,
    tags,
    sources,
  };

  const isSyncingRef = useRef(false);

  // --------------------------------------------------------------------------
  // Unsynced-changes detection (signature based dirty check)
  // --------------------------------------------------------------------------
  // Signature of the payload last confirmed to match the cloud (set on
  // successful push / pull). Persisted so the check survives reloads.
  const lastCloudSignatureRef = useRef<string | null>(null);
  const [lastCloudSignature, setLastCloudSignature] = useState<string | null>(() =>
    getStoredSyncSignature()
  );
  if (lastCloudSignatureRef.current === null && lastCloudSignature !== null) {
    lastCloudSignatureRef.current = lastCloudSignature;
  }
  const [localSignature, setLocalSignature] = useState<string>('');
  // 署名キャッシュ: 計算時点のデータ参照一覧と一緒に覚える。参照が全部
  // 同じ間は署名も同じはずなので、1分ごとの見回り等で再計算しない。
  // ただし参照を変えないその場書き換えは参照比較では見えないため、
  // 10分に1回は参照が同じでも計算し直して取りこぼしを区切る。
  const localSignatureCacheRef = useRef<{
    sig: string;
    refs: unknown[];
    computedAt: number;
  } | null>(null);
  // Baseline for upgraded installs that have no stored cloud signature yet:
  // captured only after the local signature has been stable for ~2s, so
  // staged async data loading at boot is not mistaken for user edits.
  const [initialLocalSignature, setInitialLocalSignature] = useState<string | null>(null);
  // Push requested while another sync is running: queued instead of dropped.
  const pendingPushRef = useRef<{ isAuto?: boolean; force?: boolean } | null>(null);
  // 受信後の自動送信ガード（v403→v407）: 時間制（2分）をやめ、受信合体の
  // 結果に無く削除墓標のある問題が端末に残っている間は自動送信しない。
  // 正規の新規追加（墓標なし）は止めない。
  const lastPullBaselineRef = useRef<PullBaseline | null>(null);
  const guardLogKeyRef = useRef<string>('');
  const rememberPullBaseline = (payload: GistBackupPayload) => {
    lastPullBaselineRef.current = {
      problemIds: new Set((payload.problems || []).map((p) => p.id)),
      tombstoneIds: new Set(
        (payload.deletedProblemIds || []).map((entry) => parseProblemTombstone(entry).id)
      ),
    };
    guardLogKeyRef.current = '';
  };
  // 退避箱restore後の基準更新（最終監査2）: 復元問題を受信基準へ足し
  // 墓標側から外す。しないとv407ガードが「削除済みの復活」と誤判定して
  // 自動送信が永久停止する。サーバー世代・時刻も端末記録へ反映する。
  const noteConflictRestored = useCallback(
    (recordId: string, revision?: number, updatedAt?: string) => {
      const baseline = lastPullBaselineRef.current;
      if (baseline) {
        baseline.problemIds.add(recordId);
        baseline.tombstoneIds.delete(recordId);
      }
      guardLogKeyRef.current = '';
      if (typeof revision === 'number') setStoredCfRevision(revision);
      if (updatedAt) {
        const d = new Date(updatedAt);
        if (!Number.isNaN(d.getTime())) {
          setLastSyncedAt(d);
          lastSyncedAtRef.current = d;
        }
      }
    },
    []
  );
  const guardAutoPushAfterPull = (isAuto?: boolean): boolean => {
    const decision = decideAutoPushAfterPull({
      isAuto,
      baseline: lastPullBaselineRef.current,
      currentProblemIds: latestDataRef.current.problems.map((p) => p.id),
    });
    if (!decision.blocked) return false;
    const key = decision.revivedIds.join(',');
    if (guardLogKeyRef.current !== key) {
      guardLogKeyRef.current = key;
      addLog(
        `自動送信を見送りました（削除済みの問題が端末に ${decision.revivedIds.length}問 残っています。受信し直すか手動で送信してください）`,
        'warn'
      );
    }
    return true;
  };
  // 端末間も直通（自動受信、v227）: 受信直後のクールダウンと保留中の更新
  const autoPullCooldownUntilRef = useRef(0);
  const autoPullPendingCloudRef = useRef<string | null>(null);
  const autoPullCheckInFlightRef = useRef(false);
  const autoPullLastCheckAtRef = useRef(0);
  // 未送信分の自己回復（v231）: 前回試行時刻と、判定に使う現在値の写し
  const autoPushRecoveryLastAttemptRef = useRef(0);
  // 自動保存OFFで送れていないことをログに残したか（v236、連投防止）
  const autoPushDisabledLoggedRef = useRef(false);
  const autoSyncEnabledRef = useRef(autoSyncEnabled);
  autoSyncEnabledRef.current = autoSyncEnabled;
  const initialLocalSignatureRef = useRef<string | null>(null);
  const pushRef = useRef<((options?: { isAuto?: boolean; force?: boolean }) => Promise<boolean>) | null>(null);
  // 自動送信のまとめ待ち（編集が止まって30秒後に1回だけ送る。lib/autoSyncDebounce）
  const autoSyncDebouncerRef = useRef<AutoSyncDebouncer | null>(null);
  if (!autoSyncDebouncerRef.current) {
    autoSyncDebouncerRef.current = createAutoSyncDebouncer(() => {
      void pushRef.current?.({ isAuto: true });
    });
  }
  const autoSyncDebouncer = autoSyncDebouncerRef.current;

  const markCloudSignature = useCallback((signature: string) => {
    lastCloudSignatureRef.current = signature;
    setLastCloudSignature(signature);
    setStoredSyncSignature(signature);
  }, []);

  // Helper to append log
  const addLog = useCallback((message: string, type: 'info' | 'success' | 'warn' | 'error' = 'info') => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const entry: GistSyncLogEntry = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: timeStr,
      message,
      type,
    };
    setSyncLogs((prev) => [entry, ...prev.slice(0, 49)]);
    if (type === 'error') {
      console.error(`[GistSync] ${message}`);
    } else {
      console.info(`[GistSync] ${message}`);
    }
  }, []);

  // 計測ログ（v133）: lib 側の区間計測を同期ログへ「⏱ 計測プッシュ／プル」行で出す
  const logPushTiming = useCallback<GistTimingFn>(
    (label, ms, extra) => {
      addLog(`⏱ 計測プッシュ: ${label} ${formatSyncTimingMs(ms)}${extra ? ` ${extra}` : ''}`, 'info');
    },
    [addLog]
  );
  const logPullTiming = useCallback<GistTimingFn>(
    (label, ms, extra) => {
      addLog(`⏱ 計測プル: ${label} ${formatSyncTimingMs(ms)}${extra ? ` ${extra}` : ''}`, 'info');
    },
    [addLog]
  );

  // Update last synced date
  const updateLastSyncedTime = useCallback((date: Date = new Date()) => {
    setLastSyncedAt(date);
    lastSyncedAtRef.current = date;
    try {
      localStorage.setItem(GIST_LAST_SYNCED_STORAGE_KEY, date.toISOString());
    } catch {}
  }, []);

  // Construct current full payload from local datasets
  const buildCurrentPayload = useCallback((): GistBackupPayload => {
    const cur = latestDataRef.current;
    return {
      version: 4,
      appName: '理科の箱',
      exportedAt: new Date().toISOString(),
      appVersion: '4.0.0',
      tags: cur.tags,
      sources: cur.sources,
      folders: cur.folders,
      problems: cur.problems,
      crossNotes: cur.crossNotes,
      triggerCards: cur.triggerCards,
      solutionThemes: cur.solutionThemes,
      subconsciousMemos: cur.subconsciousMemos,
      correctionRecords: cur.correctionRecords,
      tabOrder: cur.tabOrder,
      hiddenTabs: cur.hiddenTabs,
      bottomBarTabs: cur.bottomBarTabs,
      tabOrderUpdatedAt: cur.tabOrderUpdatedAt,
      reviewNewLimit: cur.reviewNewLimit,
      stuckEvents: cur.stuckEvents,
      mistakeRecords: cur.mistakeRecords,
      selectedMistakes: cur.selectedMistakes,
      sideMemos: cur.sideMemos,
      mistakePatterns: cur.mistakePatterns,
      musePatrol: cur.musePatrol,
      stuckMemos: cur.stuckMemos,
      ownReview: cur.ownReview,
      exerciseReservations: cur.exerciseReservations,
      agentInbox: cur.agentInbox,
      agentTasks: cur.agentTasks,
      mistakeJudgments: cur.mistakeJudgments,
      exerciseSessions: cur.exerciseSessions,
      aiPromptData: getStoredAiPromptData(),
    };
  }, []);

  // 署名の材料になるデータの参照一覧（tags / sources / aiPromptData は
  // 署名に含まれないので入れない）。参照が全部同じなら署名も同じ。
  const collectSignatureRefs = useCallback(
    (data: typeof latestDataRef.current): unknown[] => [
      data.problems,
      data.folders,
      data.crossNotes,
      data.triggerCards,
      data.solutionThemes,
      data.subconsciousMemos,
      data.correctionRecords,
      data.tabOrder,
      data.hiddenTabs,
      data.bottomBarTabs,
      data.tabOrderUpdatedAt,
      data.reviewNewLimit,
      data.stuckEvents,
      data.mistakeRecords,
      data.selectedMistakes,
      data.sideMemos,
      data.mistakePatterns,
      data.musePatrol,
      data.stuckMemos,
      data.ownReview,
      data.exerciseReservations,
      data.agentInbox,
      data.agentTasks,
      data.mistakeJudgments,
      data.exerciseSessions,
    ],
    []
  );

  /**
   * 現在のローカル署名。データ参照が前回計算時と全部同じで、計算から
   * 10分以内ならキャッシュを返す（1分ごとの見回りを安くする）。
   * 参照が変わっている・古い場合は計算し直してキャッシュと表示用
   * state の両方を更新するので、古い署名で未送信を見落とさない。
   * 参照を変えないその場書き換えだけは最大10分遅れて検出される。
   */
  const getCurrentLocalSignature = useCallback((): string => {
    const data = latestDataRef.current;
    const refs = collectSignatureRefs(data);
    const cache = localSignatureCacheRef.current;
    if (
      cache &&
      Date.now() - cache.computedAt < 10 * 60 * 1000 &&
      cache.refs.length === refs.length &&
      cache.refs.every((ref, i) => ref === refs[i])
    ) {
      return cache.sig;
    }
    const sig = computePayloadSignature(buildCurrentPayload());
    localSignatureCacheRef.current = { sig, refs, computedAt: Date.now() };
    setLocalSignature(sig);
    return sig;
  }, [buildCurrentPayload, collectSignatureRefs]);

  // Recompute the local content signature whenever local datasets change.
  // This is what makes unsynced changes visible even for mutation paths that
  // intentionally skip auto-sync (e.g. Markdown bulk import).
  useEffect(() => {
    if (!isInitialized) return;
    const sig = computePayloadSignature(buildCurrentPayload());
    localSignatureCacheRef.current = {
      sig,
      refs: collectSignatureRefs(latestDataRef.current),
      computedAt: Date.now(),
    };
    setLocalSignature(sig);
    if (initialLocalSignature === null) {
      const timer = setTimeout(() => {
        initialLocalSignatureRef.current = sig;
        setInitialLocalSignature(sig);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [problems, folders, crossNotes, triggerCards, solutionThemes, subconsciousMemos, correctionRecords, tabOrder, hiddenTabs, bottomBarTabs, tabOrderUpdatedAt, reviewNewLimit, stuckEvents, mistakeRecords, selectedMistakes, sideMemos, mistakePatterns, musePatrol, stuckMemos, ownReview, exerciseReservations, agentInbox, agentTasks, mistakeJudgments, exerciseSessions, tags, sources, isInitialized, buildCurrentPayload, collectSignatureRefs, initialLocalSignature]);

  const hasUnsyncedChanges = (() => {
    const backendReady = syncBackend === 'cloudflare' ? !!cfKey : !!token;
    if (!backendReady || !localSignature) return false;
    if (lastCloudSignature !== null) return localSignature !== lastCloudSignature;
    // No stored cloud signature yet (fresh install / upgraded data):
    // flag changes made during this session until the first push/pull
    // establishes the baseline signature.
    const backendLinked = syncBackend === 'cloudflare' ? !!cfKey : !!gistId;
    return backendLinked && initialLocalSignature !== null && localSignature !== initialLocalSignature;
  })();

  /**
   * Upload with automatic retry for transient failures (network blips,
   * GitHub 5xx). Auth / not-found errors are not retried.
   *
   * Retry pacing is deliberately slow: the 2026-11-17 incident showed that
   * two devices merging + retrying every few seconds trips the GitHub API
   * rate limit (403), which then makes every subsequent attempt fail too.
   * Normal failures back off 5s → 20s → 60s. Rate-limit failures are NOT
   * retried on a seconds scale at all: wait ~3 minutes between attempts
   * and say so in the log.
   */
  const uploadWithRetry = useCallback(
    async (
      tokenToUse: string,
      gistIdToUse: string | null,
      payload: GistBackupPayload,
      onTiming?: GistTimingFn,
      existingFiles?: Record<string, any>
    ): Promise<{ gistId: string; updatedAt: string; htmlUrl: string; totalParts: number }> => {
      const delays = [5000, 20000, 60000];
      const RATE_LIMIT_WAIT_MS = 180000;
      const isRateLimitError = (msg: string) =>
        /429|403/.test(msg) || /rate limit|API制限|レート制限/i.test(msg);
      let lastErr: any = null;
      let effectiveGistId = gistIdToUse;
      let usedCreateFallback = false;
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
          const result = await createOrUpdateMultiFileGist(
            tokenToUse,
            effectiveGistId,
            payload,
            undefined,
            onTiming,
            // 401 フォールバックで新規Gistを作る時は既存ファイル情報は使わない
            usedCreateFallback ? undefined : { existingFiles }
          );
          if (usedCreateFallback) {
            addLog(
              `新しいGist (${result.gistId.slice(0, 7)}) を作成して同期を復旧しました（旧Gistはそのまま残っています）`,
              'success'
            );
          }
          return result;
        } catch (err: any) {
          lastErr = err;
          const msg = String(err?.message || '');
          // If writing to the existing Gist is rejected with 401 while reads
          // still work, fall back ONCE to creating a fresh Gist (POST) with
          // the same payload and adopt its ID. This separates a broken
          // Gist/token-write state from total credential failure: if POST is
          // also rejected, the original error surfaces unchanged.
          if (!usedCreateFallback && effectiveGistId && /\(401\)|Bad credentials/.test(msg)) {
            usedCreateFallback = true;
            effectiveGistId = null;
            addLog('既存Gistへの書き込みが拒否されました（401）。新しいGistを作成して同期し直します…', 'warn');
            attempt--;
            continue;
          }
          const nonRetryable = /401|404|認証エラー|未検出|トークンが無効|存在しません/.test(msg);
          if (nonRetryable || attempt === delays.length) break;
          if (isRateLimitError(msg)) {
            addLog(
              `GitHub APIの制限中です。秒単位では再送せず、約3分待ってから自動リトライします (${attempt + 1}/${delays.length})`,
              'warn'
            );
            await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_WAIT_MS));
          } else {
            const waitMs = delays[attempt];
            addLog(`送信に失敗しました。${Math.round(waitMs / 1000)}秒後に自動リトライします (${attempt + 1}/${delays.length})`, 'warn');
            await new Promise((resolve) => setTimeout(resolve, waitMs));
          }
        }
      }
      throw lastErr;
    },
    [addLog]
  );

  /** Run a push that was queued while another sync was in flight. */
  const drainPendingPush = useCallback(() => {
    if (pendingPushRef.current && pushRef.current) {
      const opts = pendingPushRef.current;
      pendingPushRef.current = null;
      addLog('待機中の同期リクエストを実行します', 'info');
      setTimeout(() => {
        pushRef.current?.(opts);
      }, 300);
    }
  }, [addLog]);

  /**
   * 未送信分の自己回復（v231）: 編集直後の自動送信を取りこぼすと
   * 「未同期あり」のまま永久に残っていたため、起動時・画面復帰時・
   * 自動受信の後で、未同期なら自動送信を発火させる。
   * 判定は decideAutoPushRecovery（トグルOFF・同期済み・同期中・
   * デバウンス待機中・入力中・読み込み途中では送らない）。
   * 受信直後は合体結果が画面へ反映されるのを待ってから印を比べる
   * ため、呼び出し側が delayMs を付ける。
   */
  const recoverUnsyncedPush = useCallback(
    (options?: { delayMs?: number; allowHidden?: boolean }) => {
      const run = () => {
        if (
          !options?.allowHidden &&
          typeof document !== 'undefined' &&
          document.visibilityState === 'hidden'
        ) {
          return;
        }
        // 自動保存OFFは本人の設定として尊重するが、未送信分があるのに
        // 黙って送らないと「未同期あり」の理由が分からなくなるため、
        // 1回だけログに理由を残す（v236）
        if (!autoSyncEnabledRef.current) {
          if (
            !autoPushDisabledLoggedRef.current &&
            initialLocalSignatureRef.current !== null &&
            lastCloudSignatureRef.current &&
            getCurrentLocalSignature() !== lastCloudSignatureRef.current
          ) {
            autoPushDisabledLoggedRef.current = true;
            addLog(
              '未送信の変更がありますが、自動保存が無効のため自動送信していません（同期パネルで有効にできます）',
              'warn'
            );
          }
          return;
        }
        // 印の計算前に安い条件で弾く（フォーカス連打で重くしない）
        if (initialLocalSignatureRef.current === null) return;
        if (isSyncingRef.current || autoSyncDebouncer.isPending()) return;
        const backendReady =
          getSyncBackend() === 'cloudflare'
            ? !!getStoredCfSyncKey()
            : !!getStoredGistToken();
        if (!backendReady) return;
        const blocked =
          (typeof document !== 'undefined' && isAutoPullBlockedByDom(document)) ||
          isExerciseTimerRunning(latestDataRef.current.exerciseSessions);
        const should = decideAutoPushRecovery({
          autoSyncEnabled: autoSyncEnabledRef.current,
          backendReady,
          dataReady: initialLocalSignatureRef.current !== null,
          localSignature: getCurrentLocalSignature(),
          cloudSignature: lastCloudSignatureRef.current,
          syncing: isSyncingRef.current,
          debouncePending: autoSyncDebouncer.isPending(),
          blocked,
          lastAttemptAt: autoPushRecoveryLastAttemptRef.current,
          now: Date.now(),
        });
        if (!should) return;
        autoPushRecoveryLastAttemptRef.current = Date.now();
        addLog('未送信の変更があるため、自動送信します', 'info');
        void pushRef.current?.({ isAuto: true });
      };
      if (options?.delayMs && options.delayMs > 0) {
        setTimeout(run, options.delayMs);
      } else {
        run();
      }
    },
    [getCurrentLocalSignature, addLog, autoSyncDebouncer]
  );

  // 起動直後の読み込みが安定した時点で、取りこぼした未送信分を送る
  useEffect(() => {
    if (initialLocalSignature !== null) recoverUnsyncedPush();
  }, [initialLocalSignature, recoverUnsyncedPush]);

  // --------------------------------------------------------------------------
  // Background check for cloud updates (Boot & VisibilityChange)
  // --------------------------------------------------------------------------
  const checkCloudUpdatesSilently = useCallback(async () => {
    // Cloudflare 同期先の時は自動受信（端末間も直通、v227）が
    // 確認から受信まで担当するので、ここでは何もしない
    if (getSyncBackend() === 'cloudflare') return;

    const currentToken = getStoredGistToken();
    const currentGistId = getStoredGistId();
    if (!currentToken || !currentGistId || isSyncingRef.current) return;

    try {
      const meta = await fetchGistMetadata(currentToken, currentGistId);
      const cloudTime = new Date(meta.updatedAt).getTime();
      const localTime = lastSyncedAtRef.current ? lastSyncedAtRef.current.getTime() : 0;

      // If cloud has updates newer than our last sync (with 3-second skew grace)
      if (cloudTime > localTime + 3000) {
        setHasCloudUpdate(true);
        setSyncStatus((prev) => {
          if (prev === 'idle' || prev === 'synced') {
            return 'update_available';
          }
          return prev;
        });
        addLog('☁️ クラウド側に別端末からの新しい更新があります（未受信）', 'info');
      }
    } catch {
      // Silently ignore background check errors
    }
    // Gist 同期先でも、確認の後で未送信分があれば自己回復で送る（v231）。
    // クラウドが新しい場合は自動送信側のスマート合体で収束する。
    recoverUnsyncedPush();
  }, [addLog, recoverUnsyncedPush]);

  useEffect(() => {
    if (!isInitialized) return;

    // Check on mount
    checkCloudUpdatesSilently();

    // Check when user returns to this tab / app
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkCloudUpdatesSilently();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
    };
  }, [isInitialized, checkCloudUpdatesSilently]);

  // --------------------------------------------------------------------------
  // Core Actions
  // --------------------------------------------------------------------------

  /**
   * Push current local data to GitHub Gist using Multi-File Partitioning!
   * Automatically splits 100 problems per file (~200KB each), completely eliminating truncation & CORS issues!
   */
  const pushViaGist = useCallback(
    async (options?: { isAuto?: boolean; force?: boolean }): Promise<boolean> => {
      const currentToken = getStoredGistToken();
      if (!currentToken) {
        if (!options?.isAuto) {
          addLog('GitHubトークンが設定されていません', 'warn');
          setSyncErrorMessage('GitHubトークンを入力してください');
        }
        return false;
      }

      if (isSyncingRef.current) {
        // Queue instead of silently dropping: run after the current sync ends.
        pendingPushRef.current = options ?? {};
        addLog('同期中のため送信リクエストを待機キューに登録しました（完了後に自動実行されます）', 'info');
        return false;
      }

      if (guardAutoPushAfterPull(options?.isAuto)) return false;

      let currentGistId = getStoredGistId();

      // Force Push は「全部送り直す」が意味そのものなので、差分送信用の
      // ハッシュ記録を無効化して全ファイル送信にする。
      if (options?.force) {
        clearStoredFileHashes(currentGistId ?? undefined);
      }

      const pushStartedAt = performance.now();
      // 競合チェックで取得したメタデータの files は、送信側の「既存ファイル
      // 一覧」としても使い回す（v134: 二重取得の削除）。チェックが走らな
      // かった場合は undefined のまま（送信側が従来どおり自分で取得する）。
      let conflictCheckFiles: Record<string, any> | undefined;

      // Conflict Check: Before pushing to an existing Gist, verify if cloud has a newer update
      if (currentGistId && lastSyncedAtRef.current && !options?.force) {
        try {
          const metaStartedAt = performance.now();
          const meta = await fetchGistMetadata(currentToken, currentGistId);
          logPushTiming('事前確認', performance.now() - metaStartedAt);
          conflictCheckFiles = meta.files;
          const cloudTime = new Date(meta.updatedAt).getTime();
          const localTime = lastSyncedAtRef.current.getTime();

          // Allow 5-second skew for server clock drift
          if (cloudTime > localTime + 5000) {
            if (options?.isAuto) {
              // AUTO-SYNC SMART MERGE: Don't abort! Pull cloud data, merge with local data, and push the merged payload.
              addLog('☁️ クラウド側の更新を検知。自動マージ（スマート合体）を実行して同期します...', 'info');
              try {
                isSyncingRef.current = true;
                setSyncStatus('syncing');

                const currentLocal = buildCurrentPayload();
                const cloudFetch = await fetchScienceGist(currentToken, currentGistId, {
                  localPayload: currentLocal,
                  onTiming: logPushTiming,
                });
                if (cloudFetch.lightFallbackReason) {
                  addLog(
                    `⏱ 計測プッシュ: 軽い受信できず全量に（理由: ${cloudFetch.lightFallbackReason}）`,
                    'info'
                  );
                }
                const mergeStartedAt = performance.now();
                const mergedPayload = mergeGistPayloadIntoLocal(currentLocal, cloudFetch.payload);
                logPushTiming('合体', performance.now() - mergeStartedAt);

                // Apply merged dataset to local application state
                if (mergedPayload.aiPromptData) {
                  saveStoredAiPromptData(mergedPayload.aiPromptData);
                }
                // 適用結果（再合体込み）を送信・署名の基準にする（v407）
                const applyStartedAt = performance.now();
                let uploadResult!: Awaited<ReturnType<typeof uploadWithRetry>>;
                const effectivePayload = await applyMergedAndUpload({
                  mergedPayload,
                  onMergeCloudData,
                  auto: true,
                  upload: async (payload) => {
                    uploadResult = await uploadWithRetry(
                      currentToken,
                      currentGistId,
                      payload,
                      logPushTiming,
                      conflictCheckFiles
                    );
                  },
                });
                logPushTiming('適用＋送信', performance.now() - applyStartedAt);
                markCloudSignature(computePayloadSignature(effectivePayload));
                rememberPullBaseline(effectivePayload);
                const resGistId = uploadResult.gistId;
                const updatedAt = uploadResult.updatedAt;

                setStoredGistId(resGistId);
                setGistId(resGistId);
                setTotalParts(uploadResult.totalParts);
                updateLastSyncedTime(new Date(updatedAt || Date.now()));
                setHasCloudUpdate(false);
                setCloudStats({
                  problemsCount: effectivePayload.problems.length,
                  crossNotesCount: effectivePayload.crossNotes.length,
                  solutionThemesCount: effectivePayload.solutionThemes.length,
                });

                setSyncStatus('synced');
                addLog(
                  `自動スマート合体・同期完了: 問題 ${effectivePayload.problems.length}問, 経験則ノート ${effectivePayload.crossNotes.length}件 (${resGistId.slice(0, 7)})`,
                  'success'
                );
                logPushTiming('合計', performance.now() - pushStartedAt);
                return true;
              } catch (mergeErr: any) {
                console.error('[GistSync] Auto-merge failed, setting conflict status:', mergeErr);
                setHasCloudUpdate(true);
                setSyncStatus('conflict');
                setSyncErrorMessage('クラウドとの自動合体中にエラーが発生しました。手動で最新データを受信してください。');
                return false;
              } finally {
                isSyncingRef.current = false;
                drainPendingPush();
              }
            } else {
              // Manual push conflict check
              setHasCloudUpdate(true);
              setSyncStatus('conflict');
              const conflictMsg =
                '⚠️ クラウド側に別端末からの新しい更新があります。誤上書きを防ぐため、先に「クラウドから最新データを受信 (Pull)」を実行してください。';
              setSyncErrorMessage(conflictMsg);
              addLog(
                '⚠️ [上書き防止] クラウド側に新しい更新があります。先に「最新データを受信 (Pull)」を実行してください。',
                'warn'
              );
              return false;
            }
          }
        } catch (checkErr: any) {
          // 鮮度チェックが失敗したら、その回の送信は見送る（fail-closed）。
          // クラウドの状態が分からないまま送信すると、他端末の更新を
          // 上書きしてしまう恐れがあるため、警告だけで素通りさせない。
          // 状態は未同期のまま残り、次の編集・自動同期で再試行される。
          console.warn('[GistSync] Pre-push metadata check failed; aborting push:', checkErr);
          addLog(
            'クラウドの状態を確認できなかったため、送信を見送りました（次の自動同期で再試行します）',
            'warn'
          );
          return false;
        }
      }

      isSyncingRef.current = true;
      setSyncStatus('syncing');
      setSyncErrorMessage(null);

      const partsCount = Math.max(1, Math.ceil(latestDataRef.current.problems.length / PROBLEMS_PER_FILE));
      addLog(
        options?.isAuto
          ? `クラウドへ自動分割送信中 (全${partsCount}パート)...`
          : options?.force
          ? `クラウドへ強制分割送信中 (Force Push: 全${partsCount}パート)...`
          : `クラウドへ分割送信中 (全${partsCount}パート)...`,
        'info'
      );

      try {
        const buildStartedAt = performance.now();
        const payload = buildCurrentPayload();
        logPushTiming('端末データの組み立て', performance.now() - buildStartedAt);

        // If no Gist ID yet, search account for existing one first
        if (!currentGistId) {
          addLog('アカウント内の既存バックアップGistを探索中...', 'info');
          const searchRes = await findExistingScienceGist(currentToken);
          if (searchRes.gistId) {
            currentGistId = searchRes.gistId;
            setStoredGistId(currentGistId);
            setGistId(currentGistId);
            addLog(`既存のGistを発見しました (${currentGistId.slice(0, 7)}...)`, 'info');
          }
        }

        // Multi-File Partitioned Upload
        const uploadResult = await uploadWithRetry(
          currentToken,
          currentGistId,
          payload,
          logPushTiming,
          conflictCheckFiles
        );
        markCloudSignature(computePayloadSignature(payload));
        rememberPullBaseline(payload);
        const resGistId = uploadResult.gistId;
        const updatedAt = uploadResult.updatedAt;

        setStoredGistId(resGistId);
        setGistId(resGistId);
        setTotalParts(uploadResult.totalParts);
        updateLastSyncedTime(new Date(updatedAt || Date.now()));
        setHasCloudUpdate(false);
        setCloudStats({
          problemsCount: payload.problems.length,
          crossNotesCount: payload.crossNotes.length,
          solutionThemesCount: payload.solutionThemes.length,
        });

        setSyncStatus('synced');
        addLog(
          `マルチファイル送信完了: 問題 ${payload.problems.length}問 (${uploadResult.totalParts}パート分割), 経験則ノート ${payload.crossNotes.length}件 (${resGistId.slice(0, 7)})`,
          'success'
        );
        logPushTiming('合計', performance.now() - pushStartedAt);
        return true;
      } catch (err: any) {
        const msg = err.message || 'Gist同期中にエラーが発生しました';
        setSyncStatus('error');
        setSyncErrorMessage(msg);
        addLog(`送信エラー: ${msg}`, 'error');
        return false;
      } finally {
        isSyncingRef.current = false;
        drainPendingPush();
      }
    },
    [buildCurrentPayload, addLog, updateLastSyncedTime, onMergeCloudData, uploadWithRetry, markCloudSignature, drainPendingPush, logPushTiming]
  );
  /**
   * Pull data from GitHub Gist using Multi-File Assembly and smart-merge into local
   * Every file is <300KB so all files are fetched with complete contents in 1 request!
   */
  const pullViaGist = useCallback(async (): Promise<boolean> => {
    const currentToken = getStoredGistToken();
    if (!currentToken) {
      setSyncErrorMessage('GitHubトークンが設定されていません');
      addLog('GitHubトークンが設定されていません', 'warn');
      return false;
    }

    if (isSyncingRef.current) return false;
    isSyncingRef.current = true;
    setSyncStatus('syncing');
    setSyncErrorMessage(null);
    addLog('クラウドからマルチファイルを受信中 (Gist Pull)...', 'info');
    const pullStartedAt = performance.now();

    try {
      let currentGistId = getStoredGistId();

      // If Gist ID is not stored, try auto-detecting
      if (!currentGistId) {
        addLog('既存のバックアップGistを探索中...', 'info');
        const search = await findExistingScienceGist(currentToken);
        if (search.gistId) {
          currentGistId = search.gistId;
          setStoredGistId(currentGistId);
          setGistId(currentGistId);
        } else {
          throw new Error('クラウド上にまだバックアップGistがありません。まずは「クラウドへ送信」を行ってください。');
        }
      }

      // Safe multi-file assemble（まず軽い受信を試し、合わなければ全量受信）
      const localBuildStartedAt = performance.now();
      const localPayloadForFetch = buildCurrentPayload();
      logPullTiming('端末データの組み立て', performance.now() - localBuildStartedAt);
      const fetched = await fetchScienceGist(currentToken, currentGistId, {
        localPayload: localPayloadForFetch,
        onTiming: logPullTiming,
      });
      const cloudPayload = fetched.payload;
      setTotalParts(fetched.totalParts);
      if (fetched.lightFallbackReason) {
        addLog(`⏱ 計測プル: 軽い受信できず全量に（理由: ${fetched.lightFallbackReason}）`, 'info');
      }
      if (fetched.lightPull) {
        addLog(
          `軽い受信: ${fetched.lightPull.downloadedFiles.length}ファイルだけ取得し、${fetched.lightPull.reusedFiles.length}ファイルは端末内のコピーを再利用しました`,
          'info'
        );
      }

      addLog(
        `クラウドデータ受信成功: 問題 ${cloudPayload.problems.length}問 (${fetched.totalParts}パート), 経験則ノート ${cloudPayload.crossNotes.length}件`,
        'info'
      );

      // Smart Merge: combine local edits and cloud edits based on id and timestamp!
      const currentLocalPayload = buildCurrentPayload();
      const mergeStartedAt = performance.now();
      const mergedPayload = mergeGistPayloadIntoLocal(currentLocalPayload, cloudPayload);
      logPullTiming('合体', performance.now() - mergeStartedAt);

      // Execute merge to local state
      if (mergedPayload.aiPromptData) {
        saveStoredAiPromptData(mergedPayload.aiPromptData);
      }
      // App 側の適用は async（事前バックアップ＋取り込み＋保存）なので、
      // 完了まで待って初めて「保存にかかった時間」が測れる（v133）
      const applyStartedAt = performance.now();
      const effectivePayload = await applyMergedPayload(mergedPayload, onMergeCloudData);
      if (!effectivePayload) {
        // 操作前バックアップ失敗で適用されなかった。受信済みにせず、
        // クラウド更新ありのまま残して次にまた受け取れるようにする。
        setHasCloudUpdate(true);
        setSyncStatus('idle');
        addLog('操作前バックアップを保存できなかったため、受信を中止しました', 'warn');
        return false;
      }
      logPullTiming('適用（バックアップ＋保存）', performance.now() - applyStartedAt);

      updateLastSyncedTime(new Date(fetched.updatedAt));
      // Baseline for dirty-checking is the cloud payload itself: if the
      // merged local data differs from it, those local extras are unsynced.
      markCloudSignature(computePayloadSignature(cloudPayload));
      setHasCloudUpdate(false);
      setCloudStats({
        problemsCount: effectivePayload.problems.length,
        crossNotesCount: effectivePayload.crossNotes.length,
        solutionThemesCount: effectivePayload.solutionThemes.length,
      });

      setSyncStatus('synced');
      rememberPullBaseline(effectivePayload);
      const msg = `スマートマージ完了: 両端末の変更を統合しました（計 ${effectivePayload.problems.length}問・${fetched.totalParts}パート）`;
      addLog(msg, 'success');
      logPullTiming('合計', performance.now() - pullStartedAt);
      onNotify?.(msg, 'success');
      return true;
    } catch (err: any) {
      const msg = err.message || 'データ受信中にエラーが発生しました';
      setSyncStatus('error');
      setSyncErrorMessage(msg);
      addLog(`受信エラー: ${msg}`, 'error');
      return false;
    } finally {
      isSyncingRef.current = false;
      drainPendingPush();
    }
  }, [buildCurrentPayload, addLog, onMergeCloudData, updateLastSyncedTime, onNotify, markCloudSignature, drainPendingPush, logPullTiming]);

  // --------------------------------------------------------------------------
  // Cloudflare backend（v135、巡回ファイルも統一は v136）: 運び先だけ差し替え、合体・適用は Gist と共通
  // --------------------------------------------------------------------------

  const pushViaCloudflare = useCallback(
    async (options?: { isAuto?: boolean; force?: boolean }): Promise<boolean> => {
      const key = getStoredCfSyncKey();
      if (!key) {
        if (!options?.isAuto) {
          addLog('Cloudflareの合言葉が設定されていません', 'warn');
          setSyncErrorMessage('Cloudflareの合言葉を入力してください');
        }
        return false;
      }

      if (isSyncingRef.current) {
        pendingPushRef.current = options ?? {};
        addLog('同期中のため送信リクエストを待機キューに登録しました（完了後に自動実行されます）', 'info');
        return false;
      }

      if (guardAutoPushAfterPull(options?.isAuto)) return false;

      if (options?.force) {
        clearCfFileHashes();
      }

      const pushStartedAt = performance.now();

      // 事前確認: 取れなければ送信しない（fail-closed、Gist と同じ）
      let meta: CfMeta;
      try {
        const metaStartedAt = performance.now();
        meta = await fetchCfMeta(key);
        logPushTiming('事前確認', performance.now() - metaStartedAt);
      } catch (checkErr: any) {
        console.warn('[CfSync] Pre-push meta check failed; aborting push:', checkErr);
        addLog(
          'クラウドの状態を確認できなかったため、送信を見送りました（次の自動同期で再試行します）',
          'warn'
        );
        return false;
      }

      // 競合チェック: クラウドが新しければ、自動=スマート合体 / 手動=中止
      if (meta.exists && meta.updatedAt && lastSyncedAtRef.current && !options?.force) {
        const cloudTime = new Date(meta.updatedAt).getTime();
        const localTime = lastSyncedAtRef.current.getTime();
        if (cloudTime > localTime + 5000) {
          if (options?.isAuto) {
            try {
              isSyncingRef.current = true;
              setSyncStatus('syncing');
              addLog('☁️ クラウド側の更新を検知。自動マージ（スマート合体）を実行して同期します...', 'info');

              const currentLocal = buildCurrentPayload();
              const fetched = await fetchFromCloudflare(key, currentLocal, logPushTiming);
              const mergeStartedAt = performance.now();
              const mergedPayload = mergeGistPayloadIntoLocal(currentLocal, fetched.payload);
              logPushTiming('合体', performance.now() - mergeStartedAt);

              if (mergedPayload.aiPromptData) {
                saveStoredAiPromptData(mergedPayload.aiPromptData);
              }
              // 適用結果（再合体込み）を送信・署名の基準にする（v407）
              const applyStartedAt = performance.now();
              let uploadResult!: Awaited<ReturnType<typeof uploadToCloudflare>>;
              const effectivePayload = await applyMergedAndUpload({
                mergedPayload,
                onMergeCloudData,
                auto: true,
                upload: async (payload) => {
                  uploadResult = await uploadToCloudflare(key, payload, {
                    meta,
                    baseUpdatedAt: meta.updatedAt,
                    onTiming: logPushTiming,
                  });
                },
              });
              logPushTiming('適用＋送信', performance.now() - applyStartedAt);
              markCloudSignature(computePayloadSignature(effectivePayload));
              rememberPullBaseline(effectivePayload);
              setTotalParts(uploadResult.totalParts);
              updateLastSyncedTime(new Date(uploadResult.updatedAt || Date.now()));
              setHasCloudUpdate(false);
              setCloudStats({
                problemsCount: effectivePayload.problems.length,
                crossNotesCount: effectivePayload.crossNotes.length,
                solutionThemesCount: effectivePayload.solutionThemes.length,
              });
              setSyncStatus('synced');
              addLog(
                `自動スマート合体・同期完了（Cloudflare）: 問題 ${effectivePayload.problems.length}問, 経験則ノート ${effectivePayload.crossNotes.length}件`,
                'success'
              );
              logPushTiming('合計', performance.now() - pushStartedAt);
              return true;
            } catch (mergeErr: any) {
              console.error('[CfSync] Auto-merge failed:', mergeErr);
              setHasCloudUpdate(true);
              setSyncStatus('conflict');
              setSyncErrorMessage('クラウドとの自動合体中にエラーが発生しました。手動で最新データを受信してください。');
              return false;
            } finally {
              isSyncingRef.current = false;
              drainPendingPush();
            }
          }
          setHasCloudUpdate(true);
          setSyncStatus('conflict');
          const conflictMsg =
            '⚠️ クラウド側に別端末からの新しい更新があります。誤上書きを防ぐため、先に「クラウドから最新データを受信 (Pull)」を実行してください。';
          setSyncErrorMessage(conflictMsg);
          addLog(
            '⚠️ [上書き防止] クラウド側に新しい更新があります。先に「最新データを受信 (Pull)」を実行してください。',
            'warn'
          );
          return false;
        }
      }

      isSyncingRef.current = true;
      setSyncStatus('syncing');
      setSyncErrorMessage(null);
      addLog(
        options?.isAuto
          ? 'Cloudflareへ自動送信中...'
          : options?.force
          ? 'Cloudflareへ強制送信中 (Force Push)...'
          : 'Cloudflareへ送信中...',
        'info'
      );

      try {
        const buildStartedAt = performance.now();
        const payload = buildCurrentPayload();
        logPushTiming('端末データの組み立て', performance.now() - buildStartedAt);

        // ピンポン防止（v227）: 自動送信の内容がクラウド確認済みの内容と
        // 一致していたら送らない。受信・合体でクラウドと一致した端末が
        // 送り返すと、相手が受け取ってまた送り返す往復になるため。
        if (
          options?.isAuto &&
          !options?.force &&
          meta.exists &&
          shouldSkipAutoPush(
            computePayloadSignature(payload),
            lastCloudSignatureRef.current
          )
        ) {
          if (meta.updatedAt) updateLastSyncedTime(new Date(meta.updatedAt));
          setHasCloudUpdate(false);
          setSyncStatus('synced');
          addLog('自動送信を見送りました（クラウドと一致しているため）', 'info');
          return true;
        }

        // 根拠にする更新時刻: 初回（クラウドが空）なら null、強制なら今見た meta。
        // 「クラウドに実物があるのに根拠が無い」場合はサーバー側が 409 で止める。
        const baseUpdatedAt = !meta.exists
          ? null
          : options?.force
          ? meta.updatedAt ?? null
          : lastSyncedAtRef.current
          ? lastSyncedAtRef.current.toISOString()
          : null;

        const uploadResult = await uploadToCloudflare(key, payload, {
          meta,
          baseUpdatedAt,
          force: options?.force,
          onTiming: logPushTiming,
        });
        markCloudSignature(computePayloadSignature(payload));
        rememberPullBaseline(payload);
        setTotalParts(uploadResult.totalParts);
        updateLastSyncedTime(new Date(uploadResult.updatedAt || Date.now()));
        setHasCloudUpdate(false);
        setCloudStats({
          problemsCount: payload.problems.length,
          crossNotesCount: payload.crossNotes.length,
          solutionThemesCount: payload.solutionThemes.length,
        });
        setSyncStatus('synced');
        addLog(
          uploadResult.sentCount === 0
            ? `Cloudflareへ送信完了: 変更なし（全${uploadResult.skippedCount}ファイルを省略）`
            : `Cloudflareへ送信完了: 問題 ${payload.problems.length}問 (送信${uploadResult.sentCount}本／省略${uploadResult.skippedCount}本)`,
          'success'
        );
        logPushTiming('合計', performance.now() - pushStartedAt);
        return true;
      } catch (err: any) {
        if (err instanceof CfSyncError && err.status === 409) {
          setHasCloudUpdate(true);
          setSyncStatus('conflict');
          setSyncErrorMessage(
            'クラウド側に別端末からの新しい更新があります。先に「クラウドから最新データを受信 (Pull)」を実行してください。'
          );
          addLog('⚠️ [上書き防止] クラウド側に新しい更新があります。先に受信してください。', 'warn');
          return false;
        }
        const msg = err?.message || 'Cloudflare同期中にエラーが発生しました';
        setSyncStatus('error');
        setSyncErrorMessage(msg);
        addLog(`送信エラー: ${msg}`, 'error');
        return false;
      } finally {
        isSyncingRef.current = false;
        drainPendingPush();
      }
    },
    [
      buildCurrentPayload,
      addLog,
      updateLastSyncedTime,
      onMergeCloudData,
      markCloudSignature,
      drainPendingPush,
      logPushTiming,
    ]
  );

  const pullViaCloudflare = useCallback(
    async (options?: { auto?: boolean }): Promise<boolean> => {
    const isAuto = !!options?.auto;
    const key = getStoredCfSyncKey();
    if (!key) {
      if (!isAuto) {
        setSyncErrorMessage('Cloudflareの合言葉が設定されていません');
        addLog('Cloudflareの合言葉が設定されていません', 'warn');
      }
      return false;
    }

    if (isSyncingRef.current) return false;
    isSyncingRef.current = true;
    setSyncStatus('syncing');
    setSyncErrorMessage(null);
    if (!isAuto) addLog('クラウドから受信中 (Cloudflare Pull)...', 'info');
    const pullStartedAt = performance.now();

    try {
      const localBuildStartedAt = performance.now();
      const localPayloadForFetch = buildCurrentPayload();
      logPullTiming('端末データの組み立て', performance.now() - localBuildStartedAt);
      const fetched = await fetchFromCloudflare(key, localPayloadForFetch, logPullTiming, {
        // 自動受信では巡回ファイル（約1.5MB）を取り直さない。直通が担当する
        reusePatrolFromLocal: isAuto,
      });
      const cloudPayload = fetched.payload;
      setTotalParts(fetched.totalParts);
      addLog(
        `差分受信: ${fetched.downloadedFiles.length}ファイルだけ取得し、${fetched.reusedFiles.length}ファイルは端末内のコピーを再利用しました`,
        'info'
      );
      addLog(
        `クラウドデータ受信成功: 問題 ${cloudPayload.problems.length}問 (${fetched.totalParts}パート), 経験則ノート ${cloudPayload.crossNotes.length}件`,
        'info'
      );

      const currentLocalPayload = buildCurrentPayload();
      const mergeStartedAt = performance.now();
      const mergedPayload = mergeGistPayloadIntoLocal(currentLocalPayload, cloudPayload);
      logPullTiming('合体', performance.now() - mergeStartedAt);

      if (mergedPayload.aiPromptData) {
        saveStoredAiPromptData(mergedPayload.aiPromptData);
      }
      const applyStartedAt = performance.now();
      const effectivePayload = await applyMergedPayload(mergedPayload, onMergeCloudData, {
        auto: isAuto,
      });
      if (!effectivePayload) {
        // 操作前バックアップ失敗で適用されなかった。受信済みにせず、
        // クラウド更新ありのまま残して次にまた受け取れるようにする。
        setHasCloudUpdate(true);
        setSyncStatus('idle');
        addLog('操作前バックアップを保存できなかったため、受信を中止しました', 'warn');
        return false;
      }
      logPullTiming('適用（バックアップ＋保存）', performance.now() - applyStartedAt);

      updateLastSyncedTime(new Date(fetched.updatedAt));
      // 合体結果がクラウドと一致したら、その内容を「クラウド確認済み」に
      // して未送信扱いにも自動送信の対象にもしない（ピンポン防止）。
      // ローカル側の未送信分が残る場合は従来通りクラウド側を基準にする。
      const cloudSignature = computePayloadSignature(cloudPayload);
      const mergedSignature = computePayloadSignature(effectivePayload);
      markCloudSignature(
        mergedSignature === cloudSignature ? mergedSignature : cloudSignature
      );
      setHasCloudUpdate(false);
      setCloudStats({
        problemsCount: effectivePayload.problems.length,
        crossNotesCount: effectivePayload.crossNotes.length,
        solutionThemesCount: effectivePayload.solutionThemes.length,
      });

      rememberPullBaseline(effectivePayload);
      setSyncStatus('synced');
      if (isAuto) {
        const hhmm = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        addLog(`自動で受信しました ${hhmm}`, 'success');
      } else {
        const msg = `スマートマージ完了: 両端末の変更を統合しました（計 ${effectivePayload.problems.length}問・${fetched.totalParts}パート）`;
        addLog(msg, 'success');
        onNotify?.(msg, 'success');
      }
      logPullTiming('合計', performance.now() - pullStartedAt);
      return true;
    } catch (err: any) {
      if (isAuto) {
        // 自動受信の失敗は表示で邪魔せず、次の確認で再試行する
        addLog(
          `自動受信に失敗しました: ${err?.message || err}（次の確認で再試行します）`,
          'info'
        );
        setSyncStatus(lastSyncedAtRef.current ? 'synced' : 'idle');
      } else {
        const msg = err?.message || 'データ受信中にエラーが発生しました';
        setSyncStatus('error');
        setSyncErrorMessage(msg);
        addLog(`受信エラー: ${msg}`, 'error');
      }
      return false;
    } finally {
      isSyncingRef.current = false;
      if (isAuto) {
        // 受信直後は少し間を置いてから次の確認をする
        autoPullCooldownUntilRef.current = Date.now() + AUTO_PULL_COOLDOWN_MS;
      }
      drainPendingPush();
    }
    },
    [
      buildCurrentPayload,
      addLog,
      onMergeCloudData,
      updateLastSyncedTime,
      onNotify,
      markCloudSignature,
      drainPendingPush,
      logPullTiming,
    ]
  );

  // クラウド点検・修理（v304）: 新旧混在を検出し、食い違うファイルだけ
  // 送り直す。Cloudflare 同期の時だけ使う（パネル側でも出し分ける）。
  const handleCheckCloudIntegrity =
    useCallback(async (): Promise<CfIntegrityCheckResult> => {
      const key = getStoredCfSyncKey();
      if (!key) throw new Error('Cloudflareの合言葉が設定されていません');
      if (isSyncingRef.current)
        throw new Error('同期中です。終わってから点検してください');
      isSyncingRef.current = true;
      try {
        const result = await checkCloudflareIntegrity(
          key,
          buildCurrentPayload()
        );
        addLog(
          result.repairableFiles.length === 0 &&
            result.divergedFiles.length === 0
            ? `クラウド点検: ${result.checkedCount}ファイルすべて正常でした`
            : `クラウド点検: 食い違い${result.repairableFiles.length}ファイル` +
                (result.divergedFiles.length > 0
                  ? `、この端末とmanifestが違う分${result.divergedFiles.length}ファイル`
                  : ''),
          result.repairableFiles.length > 0 ? 'warn' : 'success'
        );
        return result;
      } finally {
        isSyncingRef.current = false;
        drainPendingPush();
      }
    }, [buildCurrentPayload, addLog, drainPendingPush]);

  const handleRepairCloudFiles = useCallback(
    async (check: CfIntegrityCheckResult): Promise<number> => {
      const key = getStoredCfSyncKey();
      if (!key) throw new Error('Cloudflareの合言葉が設定されていません');
      if (isSyncingRef.current)
        throw new Error('同期中です。終わってから修理してください');
      isSyncingRef.current = true;
      setSyncStatus('syncing');
      try {
        const result = await repairCloudflareFiles(
          key,
          buildCurrentPayload(),
          check
        );
        updateLastSyncedTime(new Date(result.updatedAt));
        setHasCloudUpdate(false);
        setSyncStatus('synced');
        addLog(
          `クラウド修理完了: ${result.sentCount}ファイルを送り直しました`,
          'success'
        );
        return result.sentCount;
      } catch (err: any) {
        const msg = err?.message || 'クラウド修理中にエラーが発生しました';
        setSyncStatus('error');
        setSyncErrorMessage(msg);
        addLog(`クラウド修理エラー: ${msg}`, 'error');
        throw err;
      } finally {
        isSyncingRef.current = false;
        drainPendingPush();
      }
    },
    [buildCurrentPayload, addLog, drainPendingPush, updateLastSyncedTime]
  );

  // 送信・受信の入口: 同期先の設定で運び先を切り替える
  const handlePushToCloud = useCallback(
    async (options?: { isAuto?: boolean; force?: boolean }): Promise<boolean> => {
      // 手動送信は今すぐ送るので、まとめ待ち中の自動送信は取り消す
      // （30秒後に同じ内容をもう一度送って書き込み枠を使わないため）
      if (!options?.isAuto) autoSyncDebouncer.cancel();
      return getSyncBackend() === 'cloudflare'
        ? pushViaCloudflare(options)
        : pushViaGist(options);
    },
    [pushViaCloudflare, pushViaGist, autoSyncDebouncer]
  );
  pushRef.current = handlePushToCloud;

  // --------------------------------------------------------------------------
  // 端末間も直通（自動受信、v227）
  // 起動時・画面復帰時・表示中2分ごとに、クラウドの更新時刻だけを
  // 軽く確認し、新しくなっていたら既存の受信・合体を自動実行する。
  // 文字入力中・モーダル表示中・演習タイマー中は保留し、保留が解けた
  // タイミング（5秒ごとの見回り・フォーカスが外れた時）で適用する。
  // 古い端末が先に送信する経路は、送信前の meta 確認（クラウドが
  // 新しければ先に合体）とサーバー側の baseUpdatedAt 不一致409で止まる。
  // --------------------------------------------------------------------------
  const autoPullCheck = useCallback(
    async (pendingCloudUpdatedAt?: string) => {
      if (getSyncBackend() !== 'cloudflare') return;
      const key = getStoredCfSyncKey();
      if (!key) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (autoPullCheckInFlightRef.current) return;
      const now = Date.now();
      // フォーカス連打での meta 確認の連発を防ぐ（保留の再判定は除く）
      if (!pendingCloudUpdatedAt && now - autoPullLastCheckAtRef.current < 10_000) return;
      autoPullCheckInFlightRef.current = true;
      try {
        let cloudUpdatedAt = pendingCloudUpdatedAt ?? null;
        if (!cloudUpdatedAt) {
          autoPullLastCheckAtRef.current = now;
          const meta = await fetchCfMeta(key);
          if (!meta.exists || !meta.updatedAt) return;
          cloudUpdatedAt = meta.updatedAt;
        }
        const blocked =
          (typeof document !== 'undefined' && isAutoPullBlockedByDom(document)) ||
          isExerciseTimerRunning(latestDataRef.current.exerciseSessions);
        const decision = decideAutoPull({
          isCloudflare: true,
          hasKey: true,
          cloudUpdatedAt,
          lastSyncedAt: lastSyncedAtRef.current,
          blocked,
          syncing: isSyncingRef.current,
          cooldownUntil: autoPullCooldownUntilRef.current,
          now: Date.now(),
        });
        if (decision === 'pull') {
          autoPullPendingCloudRef.current = null;
          await pullViaCloudflare({ auto: true });
          // 合体でローカル未送信分が残ったら送り返す（v231）。
          // 合体結果が画面へ反映されるのを待ってから印を比べる。
          recoverUnsyncedPush({ delayMs: 1500 });
        } else if (decision === 'defer') {
          autoPullPendingCloudRef.current = cloudUpdatedAt;
          setHasCloudUpdate(true);
        } else {
          autoPullPendingCloudRef.current = null;
          // クラウドに新しい更新が無いのに未同期なら、取りこぼした
          // 未送信分をここで送る（起動時・画面復帰時の自己回復、v231）
          recoverUnsyncedPush();
        }
      } catch (err: any) {
        // オフライン等。表示は出さないが、理由はログに残す（v236）。
        // 確認に失敗した回でも未送信分の自己回復は試みる
        // （確認の失敗が続く間、送信まで止まらないように）。
        addLog(
          `自動確認に失敗しました: ${err?.message || err}（未送信分があれば送信を試みます）`,
          'info'
        );
        recoverUnsyncedPush();
      } finally {
        autoPullCheckInFlightRef.current = false;
      }
    },
    [pullViaCloudflare, recoverUnsyncedPush, addLog]
  );

  useEffect(() => {
    if (!isInitialized) return;
    void autoPullCheck();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void autoPullCheck();
    };
    const onFocus = () => void autoPullCheck();
    const onFocusOut = () => {
      // 入力が終わった直後に保留分を適用する
      if (autoPullPendingCloudRef.current) {
        setTimeout(() => {
          if (autoPullPendingCloudRef.current) {
            void autoPullCheck(autoPullPendingCloudRef.current);
          }
        }, 300);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    document.addEventListener('focusout', onFocusOut);
    const interval = window.setInterval(() => void autoPullCheck(), AUTO_PULL_INTERVAL_MS);
    const pendingRetry = window.setInterval(() => {
      if (autoPullPendingCloudRef.current) {
        void autoPullCheck(autoPullPendingCloudRef.current);
      }
    }, AUTO_PULL_PENDING_RETRY_MS);
    // 未送信分の見回り（v236）: 自動確認が失敗・保留（入力中・モーダル・
    // タイマー中）の間は自己回復が呼ばれず、送信失敗後の再試行も
    // 次の編集か開き直しまで起きなかった。確認とは別に1分ごとに見回り、
    // 未同期なら送る（判定の歯止めは recoverUnsyncedPush 側で共通）。
    const recoveryRetry = window.setInterval(() => {
      recoverUnsyncedPush();
    }, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('focusout', onFocusOut);
      window.clearInterval(interval);
      window.clearInterval(pendingRetry);
      window.clearInterval(recoveryRetry);
    };
  }, [isInitialized, autoPullCheck, recoverUnsyncedPush]);

  const handlePullFromCloud = useCallback(async (): Promise<boolean> => {
    return getSyncBackend() === 'cloudflare' ? pullViaCloudflare() : pullViaGist();
  }, [pullViaCloudflare, pullViaGist]);

  /** 同期先が Cloudflare の時でも、Gist へ控えを保存する（既存の Gist 送信をそのまま使う） */
  const handleBackupToGist = useCallback(async (): Promise<boolean> => {
    addLog('Gistへ控えを保存します（本体の同期先はCloudflareのまま）', 'info');
    return pushViaGist({});
  }, [pushViaGist, addLog]);

  /** Cloudflare の合言葉で接続する（meta が読めれば接続成立。クラウドが空でも可） */
  const handleConnectCloudflare = useCallback(
    async (newKey: string): Promise<boolean> => {
      const clean = newKey.trim();
      if (!clean) {
        setSyncErrorMessage('合言葉を入力してください');
        return false;
      }
      setSyncStatus('syncing');
      setSyncErrorMessage(null);
      addLog('Cloudflareの合言葉を確認中...', 'info');
      try {
        const meta = await fetchCfMeta(clean);
        setStoredCfSyncKey(clean);
        setCfKey(clean);
        setSyncStatus('idle');
        addLog(
          meta.exists
            ? 'Cloudflare同期に接続しました'
            : 'Cloudflare同期に接続しました（クラウド側はまだ空です。「クラウドへ送信」で初回データを作ります）',
          'success'
        );
        return true;
      } catch (err: any) {
        setSyncStatus('error');
        setSyncErrorMessage(err?.message || 'Cloudflare接続に失敗しました');
        addLog(`Cloudflare接続失敗: ${err?.message || err}`, 'error');
        return false;
      }
    },
    [addLog]
  );

  /** 同期先の切り替え。最終同期時刻は相手先のものと混ざるのでリセットする */
  const handleSetSyncBackend = useCallback(
    (backend: SyncBackend) => {
      setSyncBackend(backend);
      setSyncBackendState(backend);
      setLastSyncedAt(null);
      lastSyncedAtRef.current = null;
      try {
        localStorage.removeItem(GIST_LAST_SYNCED_STORAGE_KEY);
      } catch {}
      setHasCloudUpdate(false);
      addLog(
        `同期先を${backend === 'cloudflare' ? 'Cloudflare' : 'Gist'}に切り替えました。最初に「クラウドから受信」して最新を取り込んでください`,
        'info'
      );
    },
    [addLog]
  );

  /**
   * Auto-detect existing Gist on the user's GitHub account
   */
  const handleAutoDetectGist = useCallback(async (): Promise<string | null> => {
    const currentToken = getStoredGistToken();
    if (!currentToken) {
      setSyncErrorMessage('GitHubトークンを入力してください');
      return null;
    }

    setSyncStatus('syncing');
    addLog('アカウント内のGistを検索中...', 'info');
    try {
      const search = await findExistingScienceGist(currentToken);
      if (search.gistId) {
        setStoredGistId(search.gistId);
        setGistId(search.gistId);
        setSyncStatus('synced');
        setHasCloudUpdate(false);
        addLog(`既存バックアップGistを検出・接続しました (${search.gistId.slice(0, 7)}...)`, 'success');
        return search.gistId;
      } else {
        setSyncStatus('idle');
        addLog('既存のバックアップGistは見つかりませんでした。「クラウドへ送信」で新規作成できます。', 'info');
        return null;
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncErrorMessage(err.message);
      addLog(`Gist検索失敗: ${err.message}`, 'error');
      return null;
    }
  }, [addLog]);

  /**
   * Connect with a new token
   */
  const handleConnect = useCallback(
    async (newToken: string): Promise<boolean> => {
      const clean = newToken.trim();
      if (!clean) {
        setSyncErrorMessage('トークンを入力してください');
        return false;
      }

      setSyncStatus('syncing');
      setSyncErrorMessage(null);
      addLog('GitHubトークンを認証中...', 'info');

      const validation = await validateGistToken(clean);
      if (!validation.valid || !validation.username) {
        setSyncStatus('error');
        setSyncErrorMessage(validation.error || 'トークン認証に失敗しました');
        addLog(`認証失敗: ${validation.error}`, 'error');
        return false;
      }

      setStoredGistToken(clean);
      setToken(clean);
      // v414: 写真用トークンの接続で通常同期をGistへ倒さない。
      // Cloudflareの合言葉がある端末はCloudflareが本線。
      if (getStoredCfSyncKey() && getSyncBackend() !== 'cloudflare') {
        setSyncBackend('cloudflare');
        setSyncBackendState('cloudflare');
        addLog('同期先はCloudflareのままです（Gistは保管庫写真だけに使います）', 'info');
      }
      setUsername(validation.username);
      setAvatarUrl(validation.avatarUrl || null);
      addLog(`GitHub認証成功: @${validation.username} さん`, 'success');

      // Automatically search for existing Gist
      try {
        const search = await findExistingScienceGist(clean);
        if (search.gistId) {
          setStoredGistId(search.gistId);
          setGistId(search.gistId);
          addLog(`接続中アカウントで作成済みのGist (${search.gistId.slice(0, 7)}) を自動検出しました！`, 'success');
        } else {
          addLog('同期用Gistは未作成です。「クラウドへ全データを送信」で自動生成されます。', 'info');
        }
      } catch {}

      setSyncStatus('idle');
      return true;
    },
    [addLog]
  );

  /**
   * Disconnect and clear local tokens
   */
  const handleDisconnect = useCallback(() => {
    autoSyncDebouncer.cancel();
    clearStoredGistToken();
    clearStoredGistId();
    setLastCloudSignature(null);
    pendingPushRef.current = null;
    setToken(null);
    setGistId(null);
    setUsername(null);
    setAvatarUrl(null);
    setSyncStatus('idle');
    setSyncErrorMessage(null);
    setHasCloudUpdate(false);
    addLog('GitHub Gistの連携を解除しました', 'info');
  }, [addLog]);

  /**
   * Flush pending debounced auto-sync immediately (e.g. before unmount, tab switch, page hide)
   */
  const flushPendingSync = useCallback(() => {
    if (autoSyncDebouncer.flush()) {
      return;
    }
    // デバウンス待機が無くても未送信分が残っていれば、閉じる前に送る（v231）。
    // 小さい送信は keepalive でページ終了後も届く形にしてある。
    recoverUnsyncedPush({ allowHidden: true });
  }, [autoSyncDebouncer, recoverUnsyncedPush]);

  /**
   * Trigger debounced auto-sync (30s after editing stops, or immediate)
   */
  const triggerDebouncedAutoSync = useCallback(
    (options?: { immediate?: boolean }) => {
      if (!autoSyncEnabled) return;
      const backendReady =
        getSyncBackend() === 'cloudflare' ? !!getStoredCfSyncKey() : !!getStoredGistToken();
      if (!backendReady) return;

      if (options?.immediate) {
        autoSyncDebouncer.trigger({ immediate: true });
        return;
      }

      setSyncStatus('pending');
      autoSyncDebouncer.trigger();
    },
    [autoSyncEnabled, autoSyncDebouncer]
  );

  // Flush pending auto-sync when page is hidden or unloading
  useEffect(() => {
    const handleBeforeUnload = () => {
      flushPendingSync();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSync();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushPendingSync]);

  /**
   * Toggle auto-sync setting
   */
  const handleToggleAutoSync = useCallback(
    (enabled: boolean) => {
      setGistAutoSyncEnabled(enabled);
      setAutoSyncState(enabled);
      if (enabled) autoPushDisabledLoggedRef.current = false;
      if (!enabled && autoSyncDebouncer.isPending()) {
        autoSyncDebouncer.cancel();
        if (syncStatus === 'pending') {
          setSyncStatus('idle');
        }
      }
      addLog(`自動保存を${enabled ? '有効' : '無効'}にしました`, 'info');
    },
    [syncStatus, addLog, autoSyncDebouncer]
  );

  // Clear logs
  const clearLogs = useCallback(() => {
    setSyncLogs([]);
  }, []);

  // On initial boot: validate stored token silently
  useEffect(() => {
    if (!isInitialized) return;
    const storedToken = getStoredGistToken();
    if (storedToken) {
      validateGistToken(storedToken).then((v) => {
        if (v.valid && v.username) {
          setUsername(v.username);
          setAvatarUrl(v.avatarUrl || null);
          const currentGistId = getStoredGistId();
          if (!currentGistId) {
            findExistingScienceGist(storedToken).then((search) => {
              if (search.gistId) {
                setStoredGistId(search.gistId);
                setGistId(search.gistId);
              }
            });
          }
        }
      });
    }
  }, [isInitialized]);

  return {
    token,
    gistId,
    username,
    avatarUrl,
    syncStatus,
    syncErrorMessage,
    syncLogs,
    lastSyncedAt,
    autoSyncEnabled,
    hasCloudUpdate,
    hasUnsyncedChanges,
    totalParts,
    cloudStats,
    localStats: {
      problemsCount: problems.length,
      crossNotesCount: crossNotes.length,
      solutionThemesCount: solutionThemes.length,
      foldersCount: folders.length,
      triggerCardsCount: triggerCards.length,
    },
    handleConnect,
    handleDisconnect,
    syncBackend,
    cfConnected: !!cfKey,
    handleConnectCloudflare,
    handleSetSyncBackend,
    handleBackupToGist,
    handlePushToCloud,
    handlePullFromCloud,
    handleCheckCloudIntegrity,
    handleRepairCloudFiles,
    handleAutoDetectGist,
    triggerDebouncedAutoSync,
    noteConflictRestored,
    flushPendingSync,
    handleToggleAutoSync,
    clearLogs,
  };
}
