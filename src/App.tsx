/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as React from 'react';
import { isStagingHostname } from './lib/appEnv';
import { useState, useEffect, useRef, useCallback, useMemo, Suspense, memo, Component, ErrorInfo, ReactNode } from 'react';
import {
  BookOpen,
  AlertTriangle,
  Sparkles,
  Notebook,
  Menu,
  X,
  Edit3,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  NotebookPen,
  Zap,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ExternalLink,
  Folder,
  Bot,
  School,
  Copy,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  Brain,
  Heart,
  PenTool,
  Maximize2,
  RotateCcw,
  RefreshCcw,
  Undo2,
  ListPlus,
  MoreHorizontal,
  Crosshair,
  FileText,
  Settings,
  Timer,
  Pin,
  Archive,
  Home,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { FilePayload, MasteryStatus, CrossProblemNote, SolutionTheme, ReviewState, CorrectionRecord, CorrectionMediaStatus, CorrectionSaveResult, MathProblem } from './types';
import {
  loadCorrectionRecords,
  saveCorrectionRecords,
  upsertCorrectionRecord,
  mergeCorrectionRecords,
  saveLocalCorrectionMedia,
  loadLocalCorrectionMedia,
  clearLocalCorrectionMedia,
  selectLocalOnlyCorrectionMediaRecords,
  type CorrectionPhotoLoadResult,
  CORRECTION_MEDIA_LOCAL_KEY_PREFIX,
  CORRECTION_RECORDS_STORAGE_KEY,
} from './lib/correctionStorage';
import { useDexieHydration } from './hooks/useDexieHydration';
import {
  loadBottomBarTabs,
  loadHiddenTabs,
  loadTabOrder,
  loadTabOrderUpdatedAt,
  saveBottomBarTabs,
  saveHiddenTabs,
  saveTabOrder,
  sanitizeBottomBarTabs,
  sanitizeHiddenTabs,
  sanitizeTabOrder,
  TAB_LABELS,
  primaryTabFor,
  type AppTab,
} from './lib/tabOrder';
import { recordLocalDeletedCorrectionRecordId, recordRestoreTombstones, clearLocalDeletedIds, getLocalDeletedProblemTombstoneEntries } from './lib/deletedIds';
import { fetchCfConflicts, resolveCfConflict, getStoredCfSyncKey } from './lib/cloudflareSync';
import { applyConflictRestore, type SyncConflictItem } from './lib/conflictShelter';
import {
  mockupLiteScreenNameForTab,
  mockupLiteTabForScreen,
  registerMockupLiteScreenHost,
} from './lib/mockupLiteBridge';
import { decideReturnPlace, type ReturnPlace } from './lib/returnPlace';
import {
  AutoBackupReason,
  AutoBackupRestoreData,
  AutoBackupSourceData,
  createAutoSnapshot,
  ensureAutoPullSnapshot,
  ensurePreOperationSnapshot,
  ensureStartupSnapshot,
} from './lib/autoBackup';
import { saveQuickKeywords } from './lib/quizUtils';
import { loadActiveMemoExerciseSession, clearLegacyMemoDoneProblemIds } from './lib/memoExerciseStorage';
import { loadActiveExamSetSession } from './lib/examSetStorage';
import {
  createSingleExerciseSession,
  loadActiveSingleExerciseSession,
  SINGLE_EXERCISE_DEFAULT_DURATIONS,
  loadLastSingleExerciseFilter,
  saveActiveSingleExerciseSession,
  saveSingleExerciseTimerState,
} from './lib/singleExerciseStorage';
import { isTabBusy } from './lib/tabBusy';
import {
  getStoredGistToken,
  getStoredGistId,
  uploadCorrectionMediaWithRecovery,
  fetchGistMetadata,
  getStoredPhotoGistId,
  fetchCorrectionMediaFile,
  clearStoredFileHashes,
  mergeGistPayloadIntoLocal,
  filterProblemsByTombstoneEntries,
  type GistBackupPayload,
} from './lib/githubGistSync';
import { getStoredAiPromptData } from './lib/externalAiPromptUtils';
import type { BackupExtraCollections } from './lib/backupUtils';
import { mergeStuckEvents } from './lib/stuckEvents';
import { mergeMistakeRecords } from './lib/mistakeRecords';
import { mergeSelectedMistakes } from './lib/selectedMistakes';
import { mergeSideMemos } from './lib/sideMemos';
import { mergeMistakePatternDocs } from './lib/mistakePatterns';
import { mergeMistakeJudgments } from './lib/mistakeJudgments';
import { mergeMusePatrolDocs } from './lib/musePatrol';
import { mergeStuckMemoDocs } from './lib/stuckMemos';
import { mergeOwnReviewDocs } from './lib/ownReview';
import { mergeAgentInboxDocs, mergeAgentTasksDocs } from './lib/agentInbox';
import { mergeReservationDocs } from './lib/exerciseReservations';
import { mergeExerciseSyncDocs } from './lib/exerciseSessions';
import ProblemList, { PROBLEMLIST_SEARCH_STORAGE_KEY } from './components/ProblemList';
// Same storage key value as exported from ProblemCatalogTab (kept local so the
// catalog tab itself can stay code-split / lazy-loaded).
const CATALOG_SEARCH_STORAGE_KEY = 'science_catalog_search_term';
// 「前回の問題」（最後に問題解説タブで表示していた問題）の端末内保存キー。
// 端末ごとの読み位置なので Gist 同期には含めない。
const LAST_OPENED_PROBLEM_STORAGE_KEY = 'science_last_opened_problem_id';
import type { MemoExerciseFilterOptions } from './lib/memoExerciseUtils';
import { useSubconsciousMemos } from './hooks/useSubconsciousMemos';
import { useStuckEvents } from './hooks/useStuckEvents';
import { useMistakeRecords } from './hooks/useMistakeRecords';
import { useSelectedMistakes } from './hooks/useSelectedMistakes';
import { useSideMemos } from './hooks/useSideMemos';
import { isSideMemoHelpPending } from './lib/sideMemos';
import SideMemoDrawer from './components/SideMemoDrawer';
import SideMemoAnchors from './components/SideMemoAnchors';
import { useMistakePatterns } from './hooks/useMistakePatterns';
import { useMusePatrol } from './hooks/useMusePatrol';
import { usePatrolDirectPull } from './hooks/usePatrolDirectPull';
import { planExplanationInboxImport } from './lib/explanationInbox';
import { applyProblemFix } from './lib/problemFix';
import { applyProblemMeta } from './lib/problemMeta';
import { countUnreadSideMemos, countUserInboxUnread,
  shouldShowHomeNewArrivalCard, groupMuseCommentsByRecordId, groupMuseCommentsByRecordProblem, groupRelatedMuseCommentsByRecordProblem, groupMuseProblemNotesByProblemId, groupMuseRepliesByTargetId, groupSideMemoRepliesByMemoId, loadPatrolWriter, patrolStatusLabel } from './lib/musePatrol';
import {
  countPendingProposalsNeedingJudgment,
  planAutoApplyProposals,
  planResolveAppliedProposalComments,
  planProposalEffectSweep,
  applyProposalToContent,
  applyRelatedProblemChanges,
  buildProposalChangeRecord,
  buildProposalResolution,
  findProposalTargetNote,
  isProposalConflicted,
  proposalNewNoteContent,
  proposalNoteCommentIds,
  resolveNoteComments,
} from './lib/noteProposals';
import {
  appendNoteProposalChange,
  applyGroupProblemLinkChanges,
} from './lib/noteAnnotations';
import { useAgentInbox } from './hooks/useAgentInbox';
import AgentProposalInbox from './components/AgentProposalInbox';
import HokudaiImportModal from './components/HokudaiImportModal';
import type { HokudaiImportResult } from './lib/hokudaiImport';
import {
  AGENT_TASK_KIND_LABELS,
  countAgentProposalsWaiting,
  countOpenAgentTasks,
  countOpenAgentTasksByKind,
  generateAgentTasks,
  reconcileAgentTasks,
  toExplanationInboxItem,
  sanitizeProposalFigureRect,
  smallUnitProposalFingerprint,
  type AgentTaskKind,
  type ProposalFigurePoint,
  type ProposalFigureRect,
} from './lib/agentInbox';
import { useStuckMemos } from './hooks/useStuckMemos';
import { useOwnReview } from './hooks/useOwnReview';
import { useExerciseReservations } from './hooks/useExerciseReservations';
import { groupStuckMemosByProblem, type StuckMemoSource } from './lib/stuckMemos';
import StuckMemoDialog from './components/StuckMemoDialog';
import NextActionDialog from './components/NextActionDialog';
import { NextActionDecisionContext, NextActionLabel } from './components/NextActionLabel';
import type { NextActionDecisionMap } from './lib/nextActionDecision';
import { useMistakeJudgments } from './hooks/useMistakeJudgments';
import { buildMistakeRiskLabelMap, buildJudgmentIndex, isMistakeJudgmentCurrent } from './lib/mistakeJudgments';
import {
  applyExerciseSectionsToLocal,
  buildExamSetSectionFromLocal,
  buildMemoSectionFromLocal,
  buildSingleSectionFromLocal,
  exerciseSectionContentKey,
  loadOrBuildExerciseSyncDoc,
  saveStoredExerciseSyncDoc,
  type ExerciseSyncDoc,
} from './lib/exerciseSessions';
import {
  EXERCISE_REMOTE_APPLIED_EVENT,
  subscribeExerciseLocalChange,
} from './lib/exerciseSyncSignal';
import MistakeRiskSection from './components/MistakeRiskSection';
import SelectionQuoteToolbar, { CorrectionQuoteTarget } from './components/SelectionQuoteToolbar';
import SectionJumpNav from './components/SectionJumpNav';
import AnalysisSectionsView from './components/AnalysisSectionsView';
import {
  resolveExplanationAnchor,
  normalizeAnchorText,
  vaultEntriesForProblem,
  decideVaultJump,
  type ExplanationAnchor,
} from './lib/explanationAnchor';
import { requestExplanationOpenAll } from './lib/explanationStages';
import ExplanationSearch from './components/ExplanationSearch';
import ReadingTextSettings from './components/ReadingTextSettings';
import { ExplanationApiGeneratePanel } from './components/ExplanationApiGeneratePanel';
import { MarkdownExplanationImportModal } from './components/MarkdownExplanationImportModal';
import { ProblemIntakeModal } from './components/ProblemIntakeModal';
import { OPEN_API_KEY_SETTINGS_EVENT } from './components/ApiKeySettings';
import { generateHokudaiMarkdownAiPrompt, saveStoredAiPromptData } from './lib/externalAiPromptUtils';
import { AiPromptEditorModal } from './components/AiPromptEditorModal';
import QuizModal from './components/QuizModal';
import ProblemFullscreenModal from './components/ProblemFullscreenModal';
import RandomQuizConfigModal from './components/RandomQuizConfigModal';
import InsightMemoSection from './components/InsightMemoSection';
import SmallUnitsSection from './components/SmallUnitsSection';
import TransferPracticeSection from './components/TransferPracticeSection';
import BioDiscourseShelf from './components/BioDiscourseShelf';
import SubjectSolvingFlow from './components/SubjectSolvingFlow';
import FigureMaskImage from './components/FigureMaskImage';
import { compressAndResizeImage } from './lib/imageUtils';
import { SubjectPayloadView } from './components/SubjectPayloadFields';
import { figureSmallUnitApproval, figureToolGuidance, problemSubject, sanitizeReadingStartPin, selectSmallUnitsForReview } from './lib/smallUnits';
import { answerPhotoPins, mergeAnswerPhotoPins, problemFigurePins } from './lib/problemLoopExtras';
import MistakeRecordsSection from './components/MistakeRecordsSection';
import SelectedMistakesSection from './components/SelectedMistakesSection';
import { useGistSync } from './hooks/useGistSync';
import ProblemEditForm from './components/ProblemEditForm';
import ChatSection from './components/ChatSection';
import ProblemRecommendations from './components/ProblemRecommendations';
import { SourceManagementModal } from './components/SourceManagementModal';
import { getStoredSources, saveStoredSources } from './lib/sourceStorage';
import { parseProblemFields } from './lib/tagUtils';
import { RenderMarkdown } from './lib/math';
import { extractEffectiveProblemText, extractEffectiveBreakthroughPoint } from './lib/problemUtils';
import { getProblemFolderIds } from './lib/folderUtils';
import {
  initialReviewState,
  isReviewCandidateProblem,
  loadReviewNewLimit,
  saveReviewNewLimit,
  sanitizeReviewNewLimit,
} from './lib/review';
import { getFolderColorConfig } from './lib/folderStorage';
import { getMasteryStatus, MASTERY_CONFIGS } from './lib/masteryUtils';

// Custom Hooks
import { useProblems } from './hooks/useProblems';
import { useFolders } from './hooks/useFolders';
import { useCrossNotes } from './hooks/useCrossNotes';
import { SopPasteNoteModal } from './components/SopPasteNoteModal';
import { composeInsightTextFromNote } from './lib/insightTextCleaner';
import { getPendingSopReturn, clearPendingSopReturn, type PendingSopReturn } from './lib/sopReturn';
import { useQuizSession } from './hooks/useQuizSession';
import { useTriggerCards } from './hooks/useTriggerCards';
import { useSolutionThemes } from './hooks/useSolutionThemes';
import { ErrorBoundary } from './components/ErrorBoundary';
import SaveFailureToast from './components/SaveFailureToast';
import UpdateBanner from './components/UpdateBanner';
import { ConfirmDialogHost, confirmDialog } from './components/ui/confirm-dialog';
import { notifySaveFailure } from './lib/saveNotice';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { diagStart, diagEnd, countRender } from './lib/diagnostics';

// ---------------------------------------------------------------------------
// Code-split (lazy) tabs & modals.
// Only the initial "problems" tab is bundled into the main chunk. Every other
// tab is downloaded on first visit (tabs are already lazily mounted via
// visitedTabs), and rarely used modals are downloaded only when first opened.
// This keeps the initial load fast, especially on mobile.
// ---------------------------------------------------------------------------
import BottomNav from './components/BottomNav';
import NotesHubSwitcher, { NOTE_HUB_TAB_IDS } from './components/NotesHubSwitcher';
import { subjectFromFields } from './lib/subjectPayload';
import SyncStatusBar from './components/SyncStatusBar';
import { useAppUiState } from './hooks/useAppUiState';
import { useCorrectionRecords } from './hooks/useCorrectionRecords';
import { useExerciseSessions } from './hooks/useExerciseSessions';
const ProblemCatalogTab = React.lazy(() => import('./components/ProblemCatalogTab'));
const PrinciplesDictionary = React.lazy(() => import('./components/PrinciplesDictionary'));
const CrossNoteTab = React.lazy(() => import('./components/CrossNoteTab'));
const MyRulesTab = React.lazy(() => import('./components/MyRulesTab'));
const TriggerCardTab = React.lazy(() => import('./components/TriggerCardTab'));
const SolutionDictionaryTab = React.lazy(() => import('./components/SolutionDictionaryTab'));
const SubconsciousMemoTab = React.lazy(() => import('./components/SubconsciousMemoTab'));
const MetaSolutionRulesTab = React.lazy(() =>
  import('./components/MetaSolutionRulesTab').then((m) => ({ default: m.MetaSolutionRulesTab }))
);
const MemoExerciseTab = React.lazy(() => import('./components/MemoExerciseTab'));
const MuseNoteTab = React.lazy(() => import('./components/MuseNoteTab'));
const ExamSetTab = React.lazy(() => import('./components/ExamSetTab'));
const SingleExerciseTab = React.lazy(() => import('./components/SingleExerciseTab'));
import CorrectionHistoryList from './components/CorrectionHistory';
import {
  examMemoRecordId,
  examRecordHasMemoData,
  splitExamMemoRecord,
} from './lib/examSetUtils';
import CorrectionIntakeModal from './components/CorrectionIntakeModal';
import ExamSetIntakeModal from './components/ExamSetIntakeModal';
const ReviewTab = React.lazy(() => import('./components/ReviewTab'));
const HomeTab = React.lazy(() => import('./components/HomeTab'));
const DataManagementModal = React.lazy(() => import('./components/DataManagementModal'));
const HandwrittenCanvasModal = React.lazy(() => import('./components/HandwrittenCanvasModal'));


// 表示のみ非表示のタブ（2026-11-12 ユーザー指示：単語帳・刷り込みメモを隠す）。
// データ・保存・Gist同期は従来通り維持される。復活させるときはこの配列を空にするだけ。
// タブの表示/非表示はユーザー設定（lib/tabOrder の hiddenTabs）で管理する。既定は単語帳・刷り込みメモが非表示。

const TabLoadingFallback = () => (
  <div className="flex-1 w-full flex items-center justify-center py-16" role="status" aria-label="読み込み中">
    <div className="flex flex-col items-center gap-3 text-slate-500">
      <div className="w-8 h-8 rounded-full border-[3px] border-slate-200 border-t-blue-500 animate-spin" />
      <span className="text-xs font-bold">読み込み中…</span>
    </div>
  </div>
);

/**
 * InactiveTabFreeze prevents child components (tabs) from re-rendering
 * when they are hidden in the background, freeing up 100% of CPU cycles for active interactions.
 * Supports render function: {() => <TabComponent />} so JSX evaluation is completely bypassed when inactive.
 */
interface InactiveTabFreezeProps {
  isActive: boolean;
  children: React.ReactNode | (() => React.ReactNode);
}

const InactiveTabFreeze = memo(
  function InactiveTabFreeze({ isActive, children }: InactiveTabFreezeProps) {
    const frozenChildrenRef = useRef<React.ReactNode>(null);

    if (isActive) {
      frozenChildrenRef.current = typeof children === 'function' ? children() : children;
    }

    // Each frozen tab gets its own Suspense boundary so a code-split tab
    // shows a lightweight spinner only inside its own area while loading.
    return (
      <React.Suspense fallback={<TabLoadingFallback />}>
        {frozenChildrenRef.current}
      </React.Suspense>
    );
  },
  (prevProps, nextProps) => {
    // If nextProps is inactive, freeze completely! Do not re-evaluate or re-render!
    if (!nextProps.isActive) {
      return true;
    }
    // If transitioning from inactive to active, must re-render to evaluate fresh children!
    if (!prevProps.isActive && nextProps.isActive) {
      return false;
    }
    // If it was active and remains active, re-render normally
    return false;
  }
);

export default function App() {
  countRender('App');

  // Navigation active tab. v26: 数学アプリに寄せ、開いた直後は問題一覧を前面に出す。
  // 今日のおすすめ問題は下タブの2番目。候補箱は巡回の提案、保管庫は記録。
  const [activeTab, setActiveTab] = useState<AppTab>('catalog');
  // ホーム「対応待ち」から経験則ノートの提案受信箱を開く合図（v365）
  const [proposalInboxOpenSignal, setProposalInboxOpenSignal] = useState(0);
  const [reviewViewSignal, setReviewViewSignal] = useState<{ view: 'today' | 'stuck'; nonce: number } | null>({ view: 'today', nonce: 1 });
  const [catalogFieldFilter, setCatalogFieldFilter] = useState<{ field: string; nonce: number } | null>(null);
  const [lastNotesTab, setLastNotesTab] = useState<AppTab>('crossNotes');

  useEffect(() => {
    try {
      localStorage.setItem('science_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  // 旧「メモ済み」手動印の削除（v324）。判定は添削履歴の有無だけになったので、
  // 端末に残っていた印の一覧は起動時に黙って消す。
  useEffect(() => {
    clearLegacyMemoDoneProblemIds();
  }, []);

  // 通知タップで開いた時（v264）: ?openTab=review / museNote ならそのタブへ。
  // 通常の起動は従来通りホームから。パラメータは読み取ったらURLから消す。
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const openTab = params.get('openTab');
      if (openTab === 'review' || openTab === 'museNote') {
        if (openTab === 'review') setReviewViewSignal({ view: 'today', nonce: Date.now() });
        setActiveTab(openTab);
        params.delete('openTab');
        const query = params.toString();
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (query ? `?${query}` : '') + window.location.hash,
        );
      }
    } catch {}
  }, []);

  // Initial filter passed to MemoExerciseTab when launching from ProblemList or Catalog
  // 画面の開閉・対象の受け渡し状態（v150で useAppUiState に集約。Issue #26 第3段-1）
  const {
    memoExerciseInitialFilter, setMemoExerciseInitialFilter,
    catalogInitialSearch, setCatalogInitialSearch,
    isScratchpadOpen, setIsScratchpadOpen,
    isFullscreenProblemOpen, setIsFullscreenProblemOpen,
    isSidebarOpen, setIsSidebarOpen,
    isProblemSearchOpen, setIsProblemSearchOpen,
    isDataManagementOpen, setIsDataManagementOpen,
    isMarkdownImportOpen, setIsMarkdownImportOpen,
    markdownImportInitialMode, setMarkdownImportInitialMode,
    isSourceManagementOpen, setIsSourceManagementOpen,
    isAiPromptEditorOpen, setIsAiPromptEditorOpen,
    isDiagnosticsOpen, setIsDiagnosticsOpen,
    lightboxImage, setLightboxImage,
    lightboxTitle, setLightboxTitle,
    pendingSop, setPendingSop,
    sopPasteOpen, setSopPasteOpen,
    mistakeQuoteDraft, setMistakeQuoteDraft,
    ownReviewTarget, setOwnReviewTarget,
    stuckMemoTarget, setStuckMemoTarget,
    vaultFocus, setVaultFocus,
    vaultReimportRecord, setVaultReimportRecord,
    museQuoteTarget, setMuseQuoteTarget,
    correctionQuoteTarget, setCorrectionQuoteTarget,
    examVaultFocus, setExamVaultFocus,
    examVaultReimportRecord, setExamVaultReimportRecord,
    singleExerciseLaunch, setSingleExerciseLaunch,
    singleVaultFocus, setSingleVaultFocus,
    singleVaultReimportRecord, setSingleVaultReimportRecord,
  } = useAppUiState();

  // 問題一覧から開いた問題の目印（v286）。解説から一覧に戻る時に、
  // その問題の周りへカードの窓を作って寄せるために使う。
  const catalogAnchorProblemIdRef = useRef<string | null>(null);
  const [catalogReturnAnchor, setCatalogReturnAnchor] = useState<{ problemId: string; nonce: number } | null>(null);
  // ミス記録の目印から解説の該当箇所へ（v417）
  const [explanationAnchorRequest, setExplanationAnchorRequest] = useState<
    ({ problemId: string; nonce: number } & ExplanationAnchor) | null
  >(null);
  const [explanationAnchorNotFound, setExplanationAnchorNotFound] = useState<string | null>(null);
  const [vaultJumpListOpen, setVaultJumpListOpen] = useState(false);
  const [isProblemIntakeOpen, setIsProblemIntakeOpen] = useState(false);
  const [intakeWaitingCount, setIntakeWaitingCount] = useState(0);
  useEffect(() => {
    const handler = () => setIsDataManagementOpen(true);
    window.addEventListener(OPEN_API_KEY_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(OPEN_API_KEY_SETTINGS_EVENT, handler);
  }, []);

  const handleStartMemoExerciseWithFilter = useCallback((filterSnapshot: MemoExerciseFilterOptions) => {
    setMemoExerciseInitialFilter(filterSnapshot);
    setActiveTab('memoExercise');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);


  // Lazy tab mounting tracker: don't mount tabs in DOM until visited at least once
  const [visitedTabs, setVisitedTabs] = useState<Record<string, boolean>>(() => ({
    catalog: true,
  }));

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  // 演習タブ（メモ演習／本番セット）と保管庫タブ（メモ／本番）のモード。
  // 旧 examSet / examVault タブはこのモード切り替えに統合した。
  // モードは最後に使ったものを保持する（localStorage）。既定は1問演習（v45、設計図は補助）。
  const [exerciseMode, setExerciseMode] = useState<'memo' | 'exam' | 'single'>(() => {
    try {
      const saved = localStorage.getItem('science_exercise_mode');
      return saved === 'exam' || saved === 'memo' ? saved : 'single';
    } catch { return 'single'; }
  });
  // 保管庫の既定は1問の記録（v41）。問題を解いた答案・採点が主で、設計図は補助。
  const [vaultMode, setVaultMode] = useState<'memo' | 'exam' | 'single'>(() => {
    try {
      const saved = localStorage.getItem('science_vault_mode');
      return saved === 'exam' || saved === 'memo' ? saved : 'single';
    } catch { return 'single'; }
  });
  useEffect(() => { try { localStorage.setItem('science_exercise_mode', exerciseMode); } catch { /* storage unavailable */ } }, [exerciseMode]);
  useEffect(() => { try { localStorage.setItem('science_vault_mode', vaultMode); } catch { /* storage unavailable */ } }, [vaultMode]);
  // 本番モード側コンテンツの初回マウント追跡（visitedTabs と同じ遅延マウント）
  const [visitedExerciseExam, setVisitedExerciseExam] = useState(false);
  const [visitedVaultExam, setVisitedVaultExam] = useState(false);
  const [visitedExerciseSingle, setVisitedExerciseSingle] = useState(false);
  const [visitedVaultSingle, setVisitedVaultSingle] = useState(true);
  useEffect(() => {
    if (activeTab === 'memoExercise' && exerciseMode === 'exam') setVisitedExerciseExam(true);
    if (activeTab === 'vault' && vaultMode === 'exam') setVisitedVaultExam(true);
    if (activeTab === 'memoExercise' && exerciseMode === 'single') setVisitedExerciseSingle(true);
    if (activeTab === 'vault' && vaultMode === 'single') setVisitedVaultSingle(true);
  }, [activeTab, exerciseMode, vaultMode]);

  // タブごとのスクロール位置の記録（セッション内のみ）。
  // 作業中（例外）のタブに戻るときだけ、離れたときの位置へ復帰させるために使う。
  const tabScrollPosRef = useRef<Record<string, number>>({});
  // 質問にためた引用の下書き（problemsState はこの後ろで宣言されるため ref で橋渡しする）
  const questionQuotesRef = useRef<string[]>([]);

  // Tab change handler that preserves scroll position and visible problem of metaRules before leaving
  const handleTabChange = useCallback((rawTab: typeof activeTab) => {
    // 統合で廃止した旧タブIDは統合先に読み替える（モード自体はここでは変えない）
    // v26: 入口は問題一覧・今日のおすすめ・候補箱・保管庫。旧ホームは問題一覧へ、旧復習は今日のおすすめへ寄せる。
    // ノート類の内部画面ID（crossNotes等）は素材側の入口から開けるよう残す。
    if (rawTab === 'today' || rawTab === 'review') {
      setReviewViewSignal({ view: rawTab === 'review' ? 'stuck' : 'today', nonce: Date.now() });
    }
    const newTab: typeof activeTab =
      rawTab === 'today' || rawTab === 'review' ? 'review'
      : rawTab === 'home' || rawTab === 'materials' || rawTab === 'notes' ? 'catalog'
      : rawTab === 'examSet' ? 'memoExercise' : rawTab === 'examVault' ? 'vault' : rawTab;
    if (NOTE_HUB_TAB_IDS.includes(newTab)) setLastNotesTab(newTab);
    if (newTab === activeTab) return;
    // 離れるタブの現在位置を記録しておく
    tabScrollPosRef.current[activeTab] =
      window.scrollY || document.documentElement.scrollTop || 0;
    if (activeTab === 'metaRules') {
      const top = window.scrollY || document.documentElement.scrollTop || 0;
      if (top > 0) {
        try {
          sessionStorage.setItem('science_meta_scroll_pos', String(top));
          localStorage.setItem('science_meta_scroll_pos', String(top));
        } catch {}
      }
      try {
        const cards = document.querySelectorAll<HTMLElement>('[data-meta-rule-card="true"]');
        for (let i = 0; i < cards.length; i++) {
          const rect = cards[i].getBoundingClientRect();
          if (rect.bottom >= 100) {
            const pId = cards[i].getAttribute('data-problem-id');
            if (pId) {
              sessionStorage.setItem('science_meta_last_problem_id', pId);
              localStorage.setItem('science_meta_last_problem_id', pId);
            }
            break;
          }
        }
      } catch {}
    }

    // スクロール方針（2026-11-21 ユーザー指示）：タブを切り替えたら原則として
    // 切り替え先を一番上から表示する。前のタブのスクロール位置の引き継ぎは断つ。
    // 例外は「作業の続きになる場面」だけ：その場合は先頭に戻さず、
    // そのタブを離れたときの位置へ復帰させる（保持はセッション内のみ）。
    // - metaRules：検索・絞り込みと位置はタブ自身が保持・復元する（調べものの途中）
    // - memoExercise：演習セッション（メモ／本番どちらか）が保存されている間
    // - review：復習セッションの途中（タブ側が tabBusy で申告）
    // - crossNotes：ノート編集中（タブ側が tabBusy で申告）
    // - problems：質問に引用をためた下書きがある間
    // 問題一覧から開いた解説から一覧へ戻る時は、開いた問題を目印に
    // その周りへ寄せる（v286。スクロール高さの覚え方式は使わない）
    const returnToCatalogAnchor =
      newTab === 'catalog' && activeTab === 'problems' && !!catalogAnchorProblemIdRef.current;
    // 経験則ノート⇄マイルールは行き来が前提（v322〜）。開いていたノートは
    // 各タブが保持するので、スクロールも離れた位置へ戻す
    const notesPairSwitch =
      (activeTab === 'crossNotes' && newTab === 'myRules') ||
      (activeTab === 'myRules' && newTab === 'crossNotes');
    const preserveScroll =
      notesPairSwitch ||
      returnToCatalogAnchor ||
      newTab === 'metaRules' ||
      (newTab === 'memoExercise' &&
        (!!loadActiveMemoExerciseSession()?.problemIds.length ||
          !!loadActiveExamSetSession()?.problemIds.length ||
          !!loadActiveSingleExerciseSession())) ||
      (newTab === 'review' && isTabBusy('review')) ||
      (newTab === 'crossNotes' && isTabBusy('crossNotes')) ||
      (newTab === 'problems' && questionQuotesRef.current.length > 0);

    if (returnToCatalogAnchor) {
      // 目印は1回だけ使う。寄せる処理は問題一覧側が受け持つ
      const problemId = catalogAnchorProblemIdRef.current as string;
      catalogAnchorProblemIdRef.current = null;
      setCatalogReturnAnchor((prev) => ({ problemId, nonce: (prev?.nonce ?? 0) + 1 }));
      setActiveTab(newTab);
    } else if (newTab === 'metaRules') {
      // 位置の復元は MetaSolutionRulesTab 自身のアンカー復元に任せる。
      // key を変えて再マウントさせ、マウント時の復元処理を確実に走らせる
      setMetaActivationCount((c) => c + 1);
      setActiveTab(newTab);
    } else if (preserveScroll && (tabScrollPosRef.current[newTab] || 0) > 0) {
      const savedTop = tabScrollPosRef.current[newTab];
      setActiveTab(newTab);
      // 切り替え先が表示されてから、離れたときの位置へ戻す
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.scrollTo({ top: savedTop, behavior: 'instant' });
        });
      });
    } else {
      // 原則：切り替え前に先頭へ戻し、切り替え先を一番上から表示する
      window.scrollTo({ top: 0, behavior: 'instant' });
      setActiveTab(newTab);
    }
  }, [activeTab, lastNotesTab]);

  // mockup-lite「場所を見る」用の画面移動受け口（v378、開発用）。
  // 受け付けるのは画面移動だけ。データ変更・操作命令は通らない。
  // 発売・公開時は連携口（lib/mockupLiteBridge.ts）ごと外す。
  useEffect(() => {
    return registerMockupLiteScreenHost({
      getScreen: () => mockupLiteScreenNameForTab(activeTab),
      navigate: (screen) => {
        const tab = mockupLiteTabForScreen(screen);
        if (!tab) return null;
        handleTabChange(tab);
        return mockupLiteScreenNameForTab(tab);
      },
    });
  }, [activeTab, handleTabChange]);

  // ホームからの問題検索の引き渡し（メモ演習の初期フィルターと同じ流儀で、
  // App レベルの state でカタログへ渡す）。カタログは sessionStorage の語を
  // マウント時にしか読まないため、storage に書くだけでは一度開いた後に効かない。
  // カタログ側が受け取って検索を実行したら onClear で null に戻すので、
  // 同じ語でも次回また渡せる。
  const handleHomeCatalogSearch = useCallback(
    (term: string) => {
      const trimmed = term.trim();
      if (!trimmed) return;
      setCatalogInitialSearch(trimmed);
      handleTabChange('catalog');
    },
    [handleTabChange]
  );
  const handleClearCatalogInitialSearch = useCallback(() => {
    setCatalogInitialSearch(null);
  }, []);

  // Webページ更新（リロード）時に計算用紙（一時的な下書き）のキャッシュを完全にリセット
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        Object.keys(sessionStorage).forEach((key) => {
          if (key.startsWith('math_quiz_scratchpad_')) {
            sessionStorage.removeItem(key);
          }
        });
      }
    } catch (_) {}
  }, []);

  // Problem edit state
  const [isEditingProblem, setIsEditingProblem] = useState(false);





  // Desktop / Tablet Sidebar collapse state (saved in localStorage)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('science_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleCollapseSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('science_sidebar_collapsed', String(next));
      } catch (e) {
        console.error("Failed to save sidebar collapsed state", e);
      }
      return next;
    });
  };

  // メタ解法タブを開くたびに増やし、key にして再マウントさせる
  // （InactiveTabFreeze の内側では isActive の変化が見えず、マウント時の位置復元が働かないため）
  const [metaActivationCount, setMetaActivationCount] = useState(0);
  const [copiedAiStudioPrompt, setCopiedAiStudioPrompt] = useState(false);


  // DOM scroll and anchor refs
  const explanationRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const prevActiveProblemIdRef = useRef<string | null>(null);

  // Tag list state
  const [tags, setTags] = useState<string[]>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const stored = localStorage.getItem('science_math_tags');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      }
    } catch (e) {
      console.error("Failed to parse stored tags", e);
    }
    return ['化学', '生物', '物理', '地学', '全般', 'その他'];
  });

  const handleUpdateTags = useCallback((newTags: string[]) => {
    setTags(newTags);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('science_math_tags', JSON.stringify(newTags));
      }
    } catch (err) {
      console.warn("Failed to store tags in localStorage:", err);
    }
  }, []);

  // Sources / University master list state
  const [sources, setSources] = useState<string[]>(getStoredSources);

  const handleUpdateSources = (newSources: string[]) => {
    setSources(newSources);
    saveStoredSources(newSources);
  };

  // 問題を開いたら解説の一番上から始める。
  // 一覧で深くスクロールした位置がそのまま残ると、解説ページの高さに
  // 合わせて一番下に張り付き、そこから smooth で上へ戻る長い移動になる
  // （途中で止まると一番下のままになる。2026-12-12 ユーザー報告）。
  // そのため開く時は即座に先頭へ寄せる。解説内検索のジャンプ・付箋メモの
  // 「位置へ」・章移動は別経路で、今まで通り smooth のまま。
  const scrollToProblem = useCallback(() => {
    // 前の画面のスクロール位置を持ち越さない
    try {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    let tries = 0;
    const attempt = () => {
      tries += 1;
      const target = explanationRef.current || document.getElementById('explanation-section') || document.getElementById('active-problem-container');
      if (target) {
        try {
          target.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
        } catch {
          const rect = target.getBoundingClientRect();
          const top = rect.top + window.pageYOffset - 80;
          window.scrollTo(0, Math.max(0, top));
        }
      } else if (tries < 20) {
        // タブ切り替え直後で解説がまだ描かれていない時は少し待って再試行
        setTimeout(attempt, 100);
      }
    };
    requestAnimationFrame(() => setTimeout(attempt, 70));
  }, []);

  // Smooth scroll to top and bottom
  const handleScrollToTop = () => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
    document.body.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleScrollToBottom = () => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ 
        top: mainScrollRef.current.scrollHeight, 
        behavior: 'smooth' 
      });
    }
    const maxScroll = Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
      document.body.offsetHeight,
      document.documentElement.offsetHeight,
      document.body.clientHeight,
      document.documentElement.clientHeight
    );
    window.scrollTo({ top: maxScroll, behavior: 'smooth' });
    document.documentElement.scrollTo({ top: maxScroll, behavior: 'smooth' });
    document.body.scrollTo({ top: maxScroll, behavior: 'smooth' });
  };

  // Filter problems by a given source/university
  const handleFilterBySource = (source: string) => {
    const trimmed = source.trim();
    if (!trimmed) return;
    try {
      sessionStorage.setItem(PROBLEMLIST_SEARCH_STORAGE_KEY, trimmed);
      sessionStorage.setItem(CATALOG_SEARCH_STORAGE_KEY, trimmed);
    } catch (e) {
      console.warn(e);
    }
    if (activeTab === 'principles' || activeTab === 'crossNotes') {
      setActiveTab('problems');
    }
  };

  // Ref bridges for circular coordination during import & reset
  const foldersHookRef = useRef<ReturnType<typeof useFolders> | null>(null);
  const crossNotesHookRef = useRef<ReturnType<typeof useCrossNotes> | null>(null);
  const gistSyncRef = useRef<ReturnType<typeof useGistSync> | null>(null);

  // 1. Problems Hook
  const problemsState = useProblems({
    tags,
    onUpdateTags: handleUpdateTags,
    sources,
    onUpdateSources: handleUpdateSources,
    onScrollToProblem: scrollToProblem,
    onImportMergeFolders: (f) => foldersHookRef.current?.handleImportMergeFolders(f),
    onImportOverwriteFolders: (f) => foldersHookRef.current?.handleImportOverwriteFolders(f),
    onResetFolders: () => foldersHookRef.current?.handleResetFolders(),
    onImportMergeCrossNotes: (n) => crossNotesHookRef.current?.handleImportMergeCrossNotes(n),
    onImportOverwriteCrossNotes: (n) => crossNotesHookRef.current?.handleImportOverwriteCrossNotes(n),
    onResetCrossNotes: () => crossNotesHookRef.current?.handleResetCrossNotes(),
    onProblemsSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  const {
    problems,
    activeProblemId,
    setActiveProblemId,
    activeProblem,
    apiError,
    setApiError,
    isInitialized,
    copiedProblemText,
    downloadedGeminiFilename,
    tempInsightMemo,
    tempInsightMemoFile,
    selectedQuestionQuotes,
    setSelectedQuestionQuotes,
    handleCopyActiveProblemText,
    handleDownloadActiveProblemGemini,
    commitInsightMemo,
    commitInsightMemoFile,
    handleAddQuoteToProblemMemo,
    handleSaveProblemEdit,
    handleAddProblem,
    handleBatchAddProblems,
    handleAddExternalExchange,
    handleDeleteChatMessage,
    handleEditChatMessage,
    handleClearChatHistory,
    handleToggleWeak,
    handleToggleFavorite,
    handleSetMasteryStatus,
    handleUpdateProblemReview,
    handleRemoveProblemFromReview,
    handleUpdateProblemDecision,
    handleUpdateProblemSimilar,
    handleUpdateProblemSmallUnits,
    handleUpdateProblemDiscourseSubmissions,
    handleUpdateProblemFigureAnnotations,
    handleUpdateProblemAnswerFigure,
    handleUpdateProblemWhiteOutputPhoto,
    handleCycleMasteryStatus,
    handleDeleteProblem,
    handleBatchDeleteProblems,
    handleSaveQuizMemo,
    handleSaveQuizMemoFile,
    handleUpdateProblemMemo,
    handleBatchRenameSource,
    handleUpdateActiveProblemExplanation,
    handleImportMerge,
    handleImportOverwrite,
    handleResetToDefault,
  } = problemsState;

  // 質問にためた引用の下書きを、タブ切り替え時のスクロール例外判定用に ref へ写す
  useEffect(() => {
    questionQuotesRef.current = selectedQuestionQuotes;
  }, [selectedQuestionQuotes]);

  // 2. Folders Hook
  const foldersState = useFolders({
    problems,
    saveProblems: problemsState.saveProblems,
    onFoldersSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  foldersHookRef.current = foldersState;

  const {
    folders,
    handleCreateFolder,
    handleUpdateFolder,
    handleDeleteFolder,
    handleMoveProblemsToFolder,
    handleUpdateProblemsFolders,
    handleAddProblemsToFolders,
    handleReorderFolders,
  } = foldersState;

  // 3. Cross Notes Hook
  const crossNotesState = useCrossNotes({
    problems,
    activeProblem,
    onNavigateToCrossNotes: () => setActiveTab('crossNotes'),
    onCrossNotesSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  crossNotesHookRef.current = crossNotesState;

  const {
    crossNotes,
    activeCrossNoteId,
    setActiveCrossNoteId,
    problemLinkedNotes,
    handleSaveCrossNote,
    handleSaveCrossNotesBatch,
    handleApplyProposalNotes,
    handleDeleteCrossNote,
    handleAddCrossNoteExchange,
    handleDeleteCrossNoteMessage,
    handleEditCrossNoteMessage,
    handleClearCrossNoteHistory,
    handleCreateNewCrossNote,
    handleCreateCrossNoteFromProposal,
    handleSaveIfThenFromProblem,
    handleAddQuoteToCrossNote,
    handleAddCardToCrossNote,
    handleUpdateCardInCrossNote,
    handleDeleteCardFromCrossNote,
  } = crossNotesState;

  // SOP 往復フロー（アプリで書き出し → AI Studio で生成 → 戻ってきて貼り付けノート化）
  useEffect(() => {
    const refresh = () => setPendingSop(getPendingSopReturn());
    refresh();
    const onVis = () => { if (!document.hidden) refresh(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  const handleDismissPendingSop = () => {
    clearPendingSopReturn();
    setPendingSop(null);
  };
  // SOP取り込みの結果表示（更新／新規作成の内訳）。しばらくしたら自動で消える
  const [sopImportResult, setSopImportResult] = useState<string | null>(null);
  useEffect(() => {
    if (!sopImportResult) return;
    const timer = setTimeout(() => setSopImportResult(null), 8000);
    return () => clearTimeout(timer);
  }, [sopImportResult]);

  // SOP取り込みの上書き判定：同タイトル（前後の空白は無視）の非ピン留めノートがあれば、
  // 最も新しい1件を更新対象にする。ピン留め（マイルール側）ノートは対象にしない。
  const findSopNoteOverwriteTarget = (title: string, pool: CrossProblemNote[]) => {
    const key = title.trim();
    if (!key) return null;
    const matches = pool.filter((n) => !n.isPinned && (n.title || '').trim() === key);
    if (!matches.length) return null;
    const target = [...matches].sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    )[0];
    return { target, duplicate: matches.length > 1 };
  };

  // モーダル側の事前確認用：取り込むタイトルのうち、上書きになるものを返す
  const getSopOverwriteTargets = (titles: string[]) => {
    const seen = new Set<string>();
    const result: { title: string; duplicate: boolean }[] = [];
    for (const t of titles) {
      const key = t.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const found = findSopNoteOverwriteTarget(t, crossNotes);
      if (found) result.push({ title: t, duplicate: found.duplicate });
    }
    return result;
  };

  const buildSopImportResult = (updatedCount: number, createdCount: number) => {
    const parts: string[] = [];
    if (updatedCount > 0) parts.push(`${updatedCount}件を更新`);
    if (createdCount > 0) parts.push(`${createdCount}件を新規作成`);
    return parts.length ? `ノートを取り込みました（${parts.join('、')}）` : null;
  };

  const handleCreateNoteFromSopPaste = (title: string, content: string) => {
    const now = new Date().toISOString();
    const found = findSopNoteOverwriteTarget(title, crossNotes);
    if (found) {
      // 同タイトルあり：本文だけを置き換える。ID・作成日・分野タグ・大分類・関連問題などは既存の値を保持する
      handleSaveCrossNote({ ...found.target, content, updatedAt: now });
      setActiveCrossNoteId(found.target.id);
      setSopImportResult(buildSopImportResult(1, 0));
    } else {
      const newNote: CrossProblemNote = {
        id: `cross_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title,
        content,
        category: JSON.stringify(['全般']),
        categories: ['全般'],
        attachedFile: null,
        relatedProblemIds: [],
        chatHistory: [],
        createdAt: now,
        updatedAt: now,
      };
      handleSaveCrossNote(newNote);
      setActiveCrossNoteId(newNote.id);
      setSopImportResult(buildSopImportResult(0, 1));
    }
    setActiveTab('crossNotes');
    setSopPasteOpen(false);
    handleDismissPendingSop();
  };

  const handleCreateManyNotesFromSopPaste = (notes: { title: string; content: string }[]) => {
    if (!notes.length) return;
    const now = new Date().toISOString();
    // 1件ずつ照合しながら手元の一覧も育てる（同じZIP内の同タイトル同士でも、2件目は1件目を更新する）
    const pool: CrossProblemNote[] = [...crossNotes];
    const updates: CrossProblemNote[] = [];
    const created: CrossProblemNote[] = [];
    let firstResultId: string | null = null;
    notes.forEach((n, i) => {
      const found = findSopNoteOverwriteTarget(n.title, pool);
      if (found) {
        const updated: CrossProblemNote = { ...found.target, content: n.content, updatedAt: now };
        const idx = pool.findIndex((p) => p.id === updated.id);
        if (idx >= 0) pool[idx] = updated;
        updates.push(updated);
        if (!firstResultId) firstResultId = updated.id;
      } else {
        const newNote: CrossProblemNote = {
          id: `cross_note_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
          title: n.title,
          content: n.content,
          category: JSON.stringify(['全般']),
          categories: ['全般'],
          attachedFile: null,
          relatedProblemIds: [],
          chatHistory: [],
          createdAt: now,
          updatedAt: now,
        };
        pool.unshift(newNote);
        created.push(newNote);
        if (!firstResultId) firstResultId = newNote.id;
      }
    });
    // まとめて1回で保存する（途中状態の保存が後から上書きしないよう。v348〜）
    // 新規分は先頭へ積む順番を入力順に保つため逆順で渡す
    void handleSaveCrossNotesBatch(updates, [...created].reverse());
    if (firstResultId) setActiveCrossNoteId(firstResultId);
    setSopImportResult(buildSopImportResult(updates.length, created.length));
    setActiveTab('crossNotes');
    setSopPasteOpen(false);
    handleDismissPendingSop();
  };

  // 4. Solution Themes Hook (典型解法インデックス辞典)
  const solutionThemesState = useSolutionThemes({
    problems,
    activeProblem,
    onNavigateToSolutionDict: () => setActiveTab('solutionDict'),
    onThemesSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  const {
    themes: solutionThemes,
    activeThemeId: activeSolutionThemeId,
    setActiveThemeId: setActiveSolutionThemeId,
    problemLinkedThemes,
    handleSaveTheme: handleSaveSolutionTheme,
    handleDeleteTheme: handleDeleteSolutionTheme,
    handleCreateNewTheme: handleCreateNewSolutionTheme,
    handleSaveIfThenFromProblem: handleSaveIfThenToSolutionDict,
    handleAddQuoteToTheme: handleAddQuoteToSolutionTheme,
    handleAddThemeExchange: handleAddSolutionThemeExchange,
    handleDeleteThemeMessage: handleDeleteSolutionThemeMessage,
    handleEditThemeMessage: handleEditSolutionThemeMessage,
    handleClearThemeHistory: handleClearSolutionThemeHistory,
    handleImportMergeThemes: handleImportMergeSolutionThemes,
    handleImportOverwriteThemes: handleImportOverwriteSolutionThemes,
    handleResetThemes: handleResetSolutionThemes,
  } = solutionThemesState;

  // 「今日の復習」の件数（reviewInfo）は、ユーザーの新規上限設定（reviewNewLimit）を
  // 使って数える必要があるため、その宣言より後ろで計算する（下記参照）。
  const handleUpdateThemeReview = useCallback(
    (id: string, reviewState: ReviewState | undefined) => {
      const target = solutionThemes.find((t) => t.id === id);
      if (target) {
        handleSaveSolutionTheme({ ...target, reviewState });
      }
    },
    [solutionThemes, handleSaveSolutionTheme]
  );

  // Mutual Migration: Cross Note (経験則ノート) -> Solution Theme (解法辞典)
  const handleMigrateCrossNoteToSolutionDict = useCallback(
    (note: CrossProblemNote, action: 'copy' | 'move') => {
      const newTheme: SolutionTheme = {
        id: `solution_theme_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: note.title,
        themeTitle: note.title,
        content: note.content,
        category: note.category,
        categories: note.categories || (note.category ? [note.category] : []),
        attachedFile: note.attachedFile ? { ...note.attachedFile } : null,
        relatedProblemIds: Array.isArray(note.relatedProblemIds) ? [...note.relatedProblemIds] : [],
        chatHistory: Array.isArray(note.chatHistory) ? note.chatHistory.map((c) => ({ ...c })) : [],
        isPinned: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (action === 'move') {
        handleDeleteCrossNote(note.id);
      }
      handleSaveSolutionTheme(newTheme);
      setActiveSolutionThemeId(newTheme.id);
      setActiveTab('solutionDict');
    },
    [handleDeleteCrossNote, handleSaveSolutionTheme, setActiveSolutionThemeId]
  );

  // Mutual Migration: Solution Theme (解法辞典) -> Cross Note (経験則ノート)
  const handleMigrateSolutionDictToCrossNote = useCallback(
    (theme: SolutionTheme, action: 'copy' | 'move') => {
      const newNote: CrossProblemNote = {
        id: `cross_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: theme.title || theme.themeTitle || '無題の手順メモ',
        content: theme.content || '',
        category: theme.category || (theme.categories && theme.categories[0]) || '',
        categories: theme.categories || (theme.category ? [theme.category] : []),
        attachedFile: theme.attachedFile ? { ...theme.attachedFile } : null,
        relatedProblemIds: Array.isArray(theme.relatedProblemIds) ? [...theme.relatedProblemIds] : [],
        chatHistory: Array.isArray(theme.chatHistory) ? theme.chatHistory.map((c) => ({ ...c })) : [],
        isPinned: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (action === 'move') {
        handleDeleteSolutionTheme(theme.id);
      }
      handleSaveCrossNote(newNote);
      setActiveCrossNoteId(newNote.id);
      setActiveTab('crossNotes');
    },
    [handleDeleteSolutionTheme, handleSaveCrossNote, setActiveCrossNoteId]
  );

  // 5. Quiz Session Hook
  const quizSessionState = useQuizSession({
    problems,
    onError: (msg) => setApiError(msg),
  });

  const {
    quizProblemId,
    setQuizProblemId,
    quizProblem,
    isQuizConfigModalOpen,
    setIsQuizConfigModalOpen,
    quizFilterOptions,
    currentQuizFilterForModal,
    setCurrentQuizFilterForModal,
    currentQuizCandidates,
    handleStartQuiz,
    handleOpenQuizConfig,
    handleStartRandomQuizWithFilter,
    handleNextRandomQuiz,
    handleRandomQuiz,
  } = quizSessionState;

  // 6. Trigger Cards Hook
  const {
    cards: triggerCards,
    addCard: handleAddTriggerCard,
    updateCard: handleUpdateTriggerCard,
    deleteCard: handleDeleteTriggerCard,
    toggleMastered: handleToggleTriggerMastered,
    resetToInitial: handleResetTriggerCards,
    importMergeCards: handleImportMergeTriggerCards,
    importOverwriteCards: handleImportOverwriteTriggerCards,
  } = useTriggerCards({
    onCardsSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7. Subconscious Memo Hook (刷り込みメモ帳)
  const subconsciousMemosHook = useSubconsciousMemos({
    onMemosSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7a. Stuck Events Hook (「詰まり」イベント履歴: クイズ自己判定・復習評価の記録)
  const stuckEventsHook = useStuckEvents({
    onEventsSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7c. Mistake Records Hook (実戦ミス記録: 模試・過去問の振り返り取り込み)
  const mistakeRecordsHook = useMistakeRecords({
    onRecordsSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7d. Selected Mistakes Hook (選択式ミス記録: 解説から選んだ「ここで間違えた」段落＋コメント)
  const selectedMistakesHook = useSelectedMistakes({
    onRecordsSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7d2. Side Memos Hook (付箋メモ: 解説の分からない箇所の引用カード＋助け依頼。v211〜)
  const sideMemosHook = useSideMemos({
    onRecordsSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  const [sideMemoOpen, setSideMemoOpen] = useState(false);
  const [sideMemoFocusId, setSideMemoFocusId] = useState<string | null>(null);
  // 付箋メモの差し込み表示（v220〜）: 開く指定のメモと、範囲を変更中のメモ
  const [expandedSideMemoId, setExpandedSideMemoId] = useState<string | null>(null);
  const [reselectSideMemoId, setReselectSideMemoId] = useState<string | null>(null);
  // 引き出しを開いた時の並び（今見えている解説に近い順）と位置ジャンプ要求（v213〜）
  const [sideMemoDrawerOrder, setSideMemoDrawerOrder] = useState<string[] | null>(null);
  const [sideMemoVisibleIds, setSideMemoVisibleIds] = useState<string[]>([]);
  const [sideMemoFocusRequest, setSideMemoFocusRequest] = useState<{ id: string; nonce: number } | null>(null);
  useEffect(() => {
    setExpandedSideMemoId(null);
    setReselectSideMemoId(null);
  }, [activeProblemId]);

  const handleSaveMistakeQuoteDraft = useCallback(() => {
    if (!mistakeQuoteDraft || !mistakeQuoteDraft.problemId || !mistakeQuoteDraft.quoteText.trim()) {
      setMistakeQuoteDraft(null);
      return;
    }
    selectedMistakesHook.addRecord({
      problemId: mistakeQuoteDraft.problemId,
      sectionTitle: mistakeQuoteDraft.sectionTitle,
      sectionIndex: mistakeQuoteDraft.sectionIndex,
      quoteText: mistakeQuoteDraft.quoteText,
      comment: mistakeQuoteDraft.comment,
    });
    setMistakeQuoteDraft(null);
  }, [mistakeQuoteDraft, selectedMistakesHook]);

  // 7e. Mistake Patterns Hook (外部AIフィードバックの判定用パターン)
  const mistakePatternsHook = useMistakePatterns({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7f. Mistake Judgments Hook (内部AI「ミスりそう」判定キャッシュ)
  const mistakeJudgmentsHook = useMistakeJudgments({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });

  // 7g. Muse Patrol Hook (巡回 Muse の書き込み: ミスノート＋記録への短評)
  const musePatrolHook = useMusePatrol({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  // 7g2. Agent Inbox Hook (エージェント用提案受け口＋タスク箱 v368〜)
  const agentInboxHook = useAgentInbox({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  // Museからのものだけ直通（v215〜）: 巡回ファイルだけは同期ボタンを
  // 押さなくても自動で取り込む（起動時・画面復帰時・Museタブを開いた時・
  // 表示中2分ごとの軽い確認）。他のデータの同期は従来通り。
  usePatrolDirectPull({
    doc: musePatrolHook.doc,
    replaceDoc: musePatrolHook.replaceDoc,
    museTabActive: activeTab === 'museNote',
    agentInboxDoc: agentInboxHook.inboxDoc,
    replaceAgentInboxDoc: agentInboxHook.replaceInboxDoc,
  });
  const museCommentsByRecordId = useMemo(
    () => groupMuseCommentsByRecordId(musePatrolHook.doc),
    [musePatrolHook.doc]
  );
  const museCommentsByRecordProblem = useMemo(
    () => groupMuseCommentsByRecordProblem(musePatrolHook.doc),
    [musePatrolHook.doc]
  );
  // 同じ回の関連問題の下にも講評を細く畳んで出す（v358〜）
  const museRelatedCommentsByRecordProblem = useMemo(
    () => groupRelatedMuseCommentsByRecordProblem(musePatrolHook.doc),
    [musePatrolHook.doc]
  );
  const museRepliesByTargetId = useMemo(
    () => groupMuseRepliesByTargetId(musePatrolHook.doc),
    [musePatrolHook.doc]
  );
  // 付箋メモ（v211〜）: 返信の引き当てと、浮きボタンのバッジ（依頼中＋未読返信）
  const sideMemoRepliesByMemoId = useMemo(
    () => groupSideMemoRepliesByMemoId(musePatrolHook.doc),
    [musePatrolHook.doc]
  );
  const activeSideMemos = useMemo(
    () =>
      activeProblem
        ? sideMemosHook.records.filter((m) => m.problemId === activeProblem.id)
        : [],
    [sideMemosHook.records, activeProblem]
  );
  // 未読バッジ（v226〜）: 未読返信のあるメモ件数を赤バッジで優先表示し、
  // 未読が無い時だけ従来の依頼中件数を出す。ホームは全問題の未読合計
  // 外部AIに今聞く（v253〜）: 付箋メモの引用＋一言を質問欄の引用にセットして下へ移動
  const handleAskExternalFromMemo = useCallback((memo: { quoteText: string; comment: string }) => {
    const quote = memo.comment.trim()
      ? `${memo.quoteText}\n\n（一言: ${memo.comment.trim()}）`
      : memo.quoteText;
    setSelectedQuestionQuotes((prev) => (prev.includes(quote) ? prev : [...prev, quote]));
    setSideMemoOpen(false);
    setExpandedSideMemoId(null);
    setTimeout(() => {
      const chatSection = document.getElementById('external-ai-chat-section');
      if (chatSection) chatSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const inputEl = document.getElementById('external-ai-question-input') as HTMLTextAreaElement | null;
      if (inputEl) inputEl.focus();
    }, 120);
  }, []);

  const sideMemoUnreadCount = useMemo(
    () => countUnreadSideMemos(musePatrolHook.doc, activeSideMemos.map((m) => m.id)),
    [activeSideMemos, musePatrolHook.doc]
  );
  const sideMemoUnreadTotal = useMemo(
    () => countUnreadSideMemos(musePatrolHook.doc, sideMemosHook.records.map((m) => m.id)),
    [sideMemosHook.records, musePatrolHook.doc]
  );
  const sideMemoPendingCount = useMemo(() => {
    let n = 0;
    for (const memo of activeSideMemos) {
      const replies = sideMemoRepliesByMemoId.get(memo.id) || [];
      if (isSideMemoHelpPending(memo, replies.map((r) => r.createdAt))) n += 1;
    }
    return n;
  }, [activeSideMemos, sideMemoRepliesByMemoId]);
  // 受信箱の既読基準の初期化（v208〜）: 導入直後に過去分が全部未読にならないよう、
  // 未設定の種類だけ今を基準にする（1回だけ効き、同期で他端末へ伝わる）
  useEffect(() => {
    if (musePatrolHook.doc) musePatrolHook.ensureInboxBaseline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!musePatrolHook.doc]);
  const museInboxUnread = countUserInboxUnread(musePatrolHook.doc);
  // ホームの新着カードは既読にしたら消え、新しい新着が来たら再び出る（v287〜）
  const showMuseNewArrivalCard = shouldShowHomeNewArrivalCard(musePatrolHook.doc);
  const patrolStatus = patrolStatusLabel(musePatrolHook.doc?.lastPatrolAt ?? null);
  // 問題の画面から直接トーク（v208〜）
  const [problemTalkOpen, setProblemTalkOpen] = useState(false);
  const [problemTalkDraft, setProblemTalkDraft] = useState('');
  const [problemTalkSent, setProblemTalkSent] = useState(false);
  // 解説画面ヘッダーの「その他」メニュー（v280: ヘッダーは主3つ＋その他に整理）
  const [isProblemMoreMenuOpen, setIsProblemMoreMenuOpen] = useState(false);

  // ノート提案の自動反映（v199〜）: 書き込み許可（directWriteAllowed）が ON の
  // ノートへの pending 提案は、受信箱での承認を待たずに取り込む。
  // 判定は処理時点のフラグで行い、edit の競合・新規ノート作成は対象外
  // （lib/noteProposals.ts の planAutoApplyProposals）。反映した提案は
  // appliedAutomatically つきで applied にし、履歴に「自動で反映済み」と残す。
  // 処理済みIDを ref で覚え、同じ描画サイクルでの二重反映を防ぐ
  // （状態が applied になれば次回以降の計画にも入らない）。
  const autoAppliedProposalIdsRef = useRef<Set<string>>(new Set());
  const autoApplyInFlightRef = useRef(false);
  const noteProposalsForAutoApply = musePatrolHook.doc?.noteProposals;
  const appliedProposalChecks = musePatrolHook.doc?.appliedProposalChecks;
  useEffect(() => {
    if (!noteProposalsForAutoApply || noteProposalsForAutoApply.length === 0) {
      if (!appliedProposalChecks || appliedProposalChecks.length === 0) return;
    }
    if (crossNotes.length === 0) return;
    if (autoApplyInFlightRef.current) return;
    // 問題一覧がまだ読み込まれていない間は、紐付け変更を含む提案だけ待たせる
    // （実在確認ができないまま取り込むと紐付けが落ちるため。v206〜）
    const eligibleProposals =
      problems.length === 0
        ? (noteProposalsForAutoApply || []).filter(
            (p) =>
              (p.addRelatedProblemIds || []).length === 0 &&
              (p.removeRelatedProblemIds || []).length === 0 &&
              (p.addGroupProblemLinks || []).length === 0 &&
              (p.removeGroupProblemLinks || []).length === 0
          )
        : noteProposalsForAutoApply || [];
    const now = new Date().toISOString();
    const plans = planAutoApplyProposals(
      eligibleProposals,
      crossNotes,
      new Set(problems.map((p) => p.id)),
      now
    );
    const fresh = plans.filter((pl) => !autoAppliedProposalIdsRef.current.has(pl.proposal.id));
    // 既に取り込み済みの対応提案分も閉じる（v335〜の移行。取り込み後に
    // 本人が未対応へ戻した分は plan 側で除外される）
    const resolveUpdates = planResolveAppliedProposalComments(
      noteProposalsForAutoApply || [],
      crossNotes,
      now
    ).filter((n) => !fresh.some((pl) => pl.noteId === n.id));
    // 取り込み済みなのに効果が残っていない分の点検・自己修復（v348〜）。
    // 問題一覧が読めるまでは紐付けの実在確認ができないので待つ。
    // 自動反映の最終形の上で点検し、全部まとめて1回で保存する。
    const workingById = new Map(crossNotes.map((n) => [n.id, n]));
    // 点検の「古い版が勝ったか」判定を壊さないよう、updatedAt は最後にまとめて進める
    for (const note of resolveUpdates) {
      workingById.set(note.id, note);
    }
    // 計画は同一ノートへの複数提案を積み上げ計算済みなので、最後の計画が最終形
    for (const pl of fresh) {
      const note = workingById.get(pl.noteId);
      if (!note) continue;
      workingById.set(pl.noteId, {
        ...note,
        content: pl.nextContent,
        relatedProblemIds: pl.nextRelatedProblemIds,
        bulletGroupLinks: pl.nextBulletGroupLinks,
        noteComments: pl.nextNoteComments,
        recentProposalChanges: pl.nextRecentProposalChanges,
      });
    }
    const sweepUpdates =
      problems.length > 0 && appliedProposalChecks && appliedProposalChecks.length > 0
        ? planProposalEffectSweep(
            appliedProposalChecks,
            Array.from(workingById.values()),
            new Set(problems.map((p) => p.id)),
            now
          )
        : [];
    for (const note of sweepUpdates) workingById.set(note.id, note);
    const changedIds = new Set<string>([
      ...resolveUpdates.map((n) => n.id),
      ...fresh.map((pl) => pl.noteId),
      ...sweepUpdates.map((n) => n.id),
    ]);
    const updates = Array.from(changedIds)
      .map((id) => workingById.get(id))
      .filter((n): n is NonNullable<typeof n> => !!n)
      .map((n) => ({ ...n, updatedAt: now }));
    if (updates.length === 0) return;
    fresh.forEach((pl) => autoAppliedProposalIdsRef.current.add(pl.proposal.id));
    autoApplyInFlightRef.current = true;
    // まとめて1回保存し、保存できてから取り込み済みにする（v348〜）。
    // 保存に失敗したら提案は未対応のまま残し、次に開いた時に再試行する
    // （このセッション内では二重反映を避けるため処理済みのままにする）。
    void handleSaveCrossNotesBatch(updates).then((saved) => {
      autoApplyInFlightRef.current = false;
      if (!saved) return;
      fresh.forEach((pl) => {
        musePatrolHook.setNoteProposalStatus(pl.proposal.id, 'applied', {
          appliedLines: pl.appliedLines,
          appliedNoteId: pl.noteId,
          appliedAutomatically: true,
        });
      });
    });
    // handleSaveCrossNotesBatch / setNoteProposalStatus は毎レンダー再生成されるため依存に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteProposalsForAutoApply, appliedProposalChecks, crossNotes, problems.length]);

  // 7h. Stuck Memos Hook (詰まりどころメモ: 解いていて詰まった場所の記録)
  const stuckMemosHook = useStuckMemos({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  const stuckMemosByProblem = useMemo(
    () => groupStuckMemosByProblem(stuckMemosHook.doc),
    [stuckMemosHook.doc]
  );
  // 7h2. Own Review Hook (自分の復習リスト: 理由がタイトルになる本人のリスト)
  const ownReviewHook = useOwnReview({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  const ownReviewProblemIds = useMemo(
    () => new Set((ownReviewHook.doc?.items || []).map((it) => it.problemId)),
    [ownReviewHook.doc]
  );
  // 復習リスト提案の自動追加（v222〜）: 巡回ファイルの reviewProposals を
  // 復習リストへ入れる。巡回データ自体は v215 の直通取り込み
  // （起動・復帰・Museタブ・表示中2分ごと）で届くので、ここでは
  // 提案が変わるたびに冪等な追加を試みるだけ。問題一覧がまだ
  // 読み込まれていない間は待つ（実在確認ができないため）。
  // 既にある問題は重複せず、本人が外したものは墓標で戻らない
  // （lib/ownReview.ts の applyReviewProposals）。
  const reviewProposalsForApply = musePatrolHook.doc?.reviewProposals;
  const ownReviewDocForApply = ownReviewHook.doc;
  useEffect(() => {
    if (!reviewProposalsForApply || reviewProposalsForApply.length === 0) return;
    if (problems.length === 0) return;
    ownReviewHook.applyReviewProposals(
      reviewProposalsForApply,
      new Set(problems.map((p) => p.id))
    );
    // applyReviewProposals は固定参照。ownReviewDocForApply は
    // 同期で復習リストが差し替わった直後の再判定用に依存へ入れる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewProposalsForApply, problems, ownReviewDocForApply]);

  // 解説の取り込み箱の自動取り込み（v238〜）: muse_patrol.json の
  // explanationInbox に積まれた AI Studio 生成の6章解説を、既存の
  // Markdown一括取り込みと同じパーサで読み、君の問題ぜんぶへ追加する。
  // 重複（同じ問題文）は確認待ち（duplicate）にし、本人が「既存を上書き」
  // 「別問題として追加」「やめる」を選ぶ（v279）。形式が
  // 合わないものは理由つきで箱に残す（error）。結果は status で
  // 書き戻すので、書き手（解説担当のMuse）が後から確認できる。
  // 問題一覧がまだ読み込まれていない間は待つ（重複判定ができないため）。
  const explanationInboxItems = musePatrolHook.doc?.explanationInbox;
  const processedExplanationInboxIdsRef = useRef<Set<string>>(new Set());
  const applyExplanationInboxPlans = useCallback(
    (forceIds?: Set<string>, overwriteIds?: Set<string>) => {
      const items = musePatrolHook.doc?.explanationInbox || [];
      if (items.length === 0 || problems.length === 0) return;
      const plans = planExplanationInboxImport(
        items,
        { problems, sources, folders, tags, deletedProblemIds: getLocalDeletedProblemTombstoneEntries() },
        { forceIds, overwriteIds }
      ).filter(
        (pl) =>
          forceIds?.has(pl.item.id) ||
          overwriteIds?.has(pl.item.id) ||
          !processedExplanationInboxIdsRef.current.has(pl.item.id)
      );
      if (plans.length === 0) return;
      plans.forEach((pl) => processedExplanationInboxIdsRef.current.add(pl.item.id));
      const newProblems = plans
        .filter((pl) => pl.action === 'apply')
        .map((pl) => (pl as { problem: (typeof problems)[number] }).problem);
      // 上書き分は同じIDの問題をその場で差し替える（並び・記録の紐づけは不変）
      const overwrittenById = new Map(
        plans
          .filter((pl) => pl.action === 'overwrite')
          .map((pl) => {
            const problem = (pl as { problem: (typeof problems)[number] }).problem;
            return [problem.id, problem] as const;
          })
      );
      if (newProblems.length > 0 || overwrittenById.size > 0) {
        problemsState.saveProblems([
          ...newProblems,
          ...problems.map((p) => overwrittenById.get(p.id) || p),
        ]);
      }
      musePatrolHook.setExplanationInboxStatuses(
        plans.map((pl) =>
          pl.action === 'apply' || pl.action === 'overwrite'
            ? { id: pl.item.id, status: 'applied' as const, appliedProblemId: pl.problem.id }
            : pl.action === 'already-applied'
              ? { id: pl.item.id, status: 'applied' as const, appliedProblemId: pl.appliedProblemId }
              : pl.action === 'duplicate'
                ? {
                    id: pl.item.id,
                    status: 'duplicate' as const,
                    duplicateProblemId: pl.duplicateProblemId,
                    duplicateTitle: pl.duplicateTitle,
                  }
                : { id: pl.item.id, status: 'error' as const, errorReason: pl.reason }
        )
      );
    },
    // musePatrolHook / problemsState は毎レンダー再生成されるため依存に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [explanationInboxItems, problems, sources, folders, tags]
  );
  useEffect(() => {
    if (!explanationInboxItems || explanationInboxItems.length === 0) return;
    if (!explanationInboxItems.some((i) => i.status === 'pending')) return;
    applyExplanationInboxPlans();
  }, [explanationInboxItems, applyExplanationInboxPlans]);
  // 取り込み承認（ホームと問題一覧で共用。状態は explanationInbox 1つだけ）
  const handleApproveExplanationInbox = useCallback(
    (itemId: string) => {
      applyExplanationInboxPlans(new Set([itemId]));
    },
    [applyExplanationInboxPlans]
  );
  // 既存を上書き（v279）: 直前に控えを取り、取れなければ上書きしない
  // （失敗の通知は capturePreOperationSnapshot 側が出し、カードは確認待ちのまま残る）。
  const handleOverwriteExplanationInbox = useCallback(
    async (itemId: string) => {
      const snapshotOk = await capturePreOperationSnapshot('解説上書き前');
      if (!snapshotOk) return;
      applyExplanationInboxPlans(undefined, new Set([itemId]));
    },
    // capturePreOperationSnapshot は後方で定義される安定したコールバック
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyExplanationInboxPlans]
  );
  // まとめて既存を上書き（v354）: 控えは1回だけ取り、確認待ち全件を一度に上書き
  const handleOverwriteAllExplanationInbox = useCallback(
    async (itemIds: string[]) => {
      if (itemIds.length === 0) return;
      const snapshotOk = await capturePreOperationSnapshot('解説上書き前');
      if (!snapshotOk) return;
      applyExplanationInboxPlans(undefined, new Set(itemIds));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyExplanationInboxPlans]
  );
  const handleRejectExplanationInbox = useCallback(
    (itemId: string) => {
      musePatrolHook.setExplanationInboxStatuses([{ id: itemId, status: 'rejected' }]);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [explanationInboxItems]
  );
  const handleOpenExplanationInboxProblem = useCallback(
    (problemId: string) => {
      setActiveProblemId(problemId);
      setActiveTab('problems');
      scrollToProblem();
    },
    [setActiveProblemId]
  );
  // エージェント用タスク箱（v368〜）: 既存データからタスクを自動で立て、
  // agent_tasks.json へ同期してエージェントが拾えるようにする。
  // 材料が解消したタスクは閉じ、提案が届いたタスクも閉じる。
  // 読み込み途中の空データで誤って閉じないよう、問題とノートが
  // 読み込めるまでは立てない。
  const agentTasksDocForReconcile = agentInboxHook.tasksDoc;
  const agentProposalsForTasks = agentInboxHook.inboxDoc?.proposals;
  const sideMemoRepliesForTasks = musePatrolHook.doc?.sideMemoReplies;
  const recommendationsForTasks = musePatrolHook.doc?.recommendations;
  useEffect(() => {
    if (!problemsState.isInitialized || problems.length === 0) return;
    if (crossNotes.length === 0) return;
    const mistakeLatest = new Map<string, string>();
    const mistakeDetail = new Map<string, string>();
    for (const r of selectedMistakesHook.records) {
      if (!r.problemId) continue;
      const at = r.updatedAt || r.createdAt;
      if (at > (mistakeLatest.get(r.problemId) || '')) mistakeLatest.set(r.problemId, at);
    }
    for (const r of mistakeRecordsHook.records) {
      if (!r.problemId) continue;
      const at = r.createdAt;
      if (at > (mistakeLatest.get(r.problemId) || '')) {
        mistakeLatest.set(r.problemId, at);
        // 巡回は問題・解説・ミス中心（v28）: 小問・場面・落とし方を材料に渡す
        mistakeDetail.set(r.problemId, [
          r.subquestionLabel && `小問${r.subquestionLabel}`,
          r.scene && `場面：${r.scene}`,
          r.droppingWay && `落とし方：${r.droppingWay}`,
          r.chainBreak && `連鎖の切れた場所：${r.chainBreak}`,
          r.whatWrong,
        ].filter(Boolean).join('／'));
      }
    }
    const generated = generateAgentTasks({
      notes: crossNotes,
      problems,
      sideMemos: sideMemosHook.records,
      sideMemoReplies: (sideMemoRepliesForTasks || []).map((r) => ({
        memoId: r.memoId,
        createdAt: r.createdAt,
      })),
      mistakeProblems: Array.from(mistakeLatest.entries()).map(([problemId, at]) => ({
        problemId,
        at,
        detail: mistakeDetail.get(problemId),
      })),
      ownReviewProblemIds,
      recommendationProblemIds: new Set(
        (recommendationsForTasks || []).map((r) => r.problemId)
      ),
    });
    const proposalTaskIds = new Set(
      (agentProposalsForTasks || [])
        .filter((p) => p.taskId && p.status !== 'rejected')
        .map((p) => p.taskId as string)
    );
    const next = reconcileAgentTasks(
      agentTasksDocForReconcile,
      generated,
      proposalTaskIds
    );
    if (next) agentInboxHook.setTasks(next);
    // agentInboxHook.setTasks は固定参照。材料が変わった時だけ突き合わせる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    problemsState.isInitialized,
    problems,
    crossNotes,
    sideMemosHook.records,
    sideMemoRepliesForTasks,
    selectedMistakesHook.records,
    mistakeRecordsHook.records,
    ownReviewProblemIds,
    recommendationsForTasks,
    agentProposalsForTasks,
    agentTasksDocForReconcile,
  ]);
  const agentTaskCount = countOpenAgentTasks(agentInboxHook.tasksDoc);
  const agentTaskBreakdown = (() => {
    const byKind = countOpenAgentTasksByKind(agentInboxHook.tasksDoc);
    return (Object.keys(byKind) as AgentTaskKind[])
      .filter((k) => byKind[k] > 0)
      .map((k) => `${AGENT_TASK_KIND_LABELS[k]}${byKind[k]}件`)
      .join('・');
  })();
  const agentProposalWaitingCount = countAgentProposalsWaiting(agentInboxHook.inboxDoc);
  const [agentProposalInboxOpen, setAgentProposalInboxOpen] = useState(false);
  const [hokudaiImportOpen, setHokudaiImportOpen] = useState(false);

  // 北大過去問の取り込み（v21）: 素材は科目棚へ、小さい単位は候補箱へ。
  // 承認するまで単位は本登録されず、今日の分にも出ない。
  const handleHokudaiImport = useCallback(async (result: HokudaiImportResult): Promise<boolean> => {
    if (!result.problems.length && !result.proposals.length) return false;
    const snapshotOk = await capturePreOperationSnapshot('一括取込み前');
    if (!snapshotOk) return false;
    if (result.problems.length) {
      const existingIds = new Set(problems.map((pr) => pr.id));
      const fresh = result.problems.filter((pr) => !existingIds.has(pr.id));
      if (fresh.length) problemsState.saveProblems([...fresh, ...problems]);
    }
    if (result.proposals.length) agentInboxHook.addProposals(result.proposals);
    return true;
  // capturePreOperationSnapshot は後方で定義される安定したコールバック
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problems, agentInboxHook]);

  // 競合退避箱（v401）: 提案箱を開いた時にサーバーから読み、無い時は表示しない。
  const [syncConflicts, setSyncConflicts] = useState<SyncConflictItem[]>([]);
  useEffect(() => {
    if (!agentProposalInboxOpen) return;
    const key = getStoredCfSyncKey();
    if (!key) return;
    let cancelled = false;
    fetchCfConflicts(key)
      .then((items) => { if (!cancelled) setSyncConflicts(items); })
      .catch(() => { /* 読めなければ出さない（退避自体はサーバーに残る） */ });
    return () => { cancelled = true; };
  }, [agentProposalInboxOpen]);

  const handleRestoreConflict = useCallback(async (conflictId: number) => {
    const item = syncConflicts.find((c) => c.id === conflictId);
    const key = getStoredCfSyncKey();
    if (!item || !key) return;
    const nextProblems = applyConflictRestore(problems, item);
    if (!nextProblems) return;
    const snapshotOk = await capturePreOperationSnapshot('競合した編集に戻す前');
    if (!snapshotOk) return;
    // サーバー側の墓標を解いてから端末へ適用し、通常同期で送る。
    const restored = await resolveCfConflict(key, conflictId, 'restore');
    clearLocalDeletedIds('problems', [item.record_id]);
    gistSyncRef.current?.noteConflictRestored(item.record_id, restored.revision, restored.updatedAt);
    problemsState.saveProblems(nextProblems);
    setSyncConflicts((prev) => prev.filter((c) => c.id !== conflictId));
  }, [syncConflicts, problems, problemsState]);

  const handleDiscardConflict = useCallback(async (conflictId: number) => {
    const key = getStoredCfSyncKey();
    if (!key) return;
    await resolveCfConflict(key, conflictId, 'discard');
    setSyncConflicts((prev) => prev.filter((c) => c.id !== conflictId));
  }, []);

  // 論述で同じ語を2回落としたら知識カード候補として候補箱へ（承認するまで本登録しない）
  const handleProposeBioKnowledgeCards = useCallback((problem: MathProblem, keywords: string[]) => {
    const now = new Date().toISOString();
    const hash = (text: string) => {
      let h = 0;
      for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
      return Math.abs(h).toString(36);
    };
    agentInboxHook.addProposals(keywords.map((keyword) => {
      const unitPrompt = `論述キーワード「${keyword}」を言える？`;
      return {
        id: `small-unit-bio-keyword-${problem.id}-${hash(keyword)}`,
        kind: 'small-unit' as const,
        proposer: '論述キーワード履歴',
        createdAt: now,
        status: 'pending' as const,
        reason: '同じ語を2回落とした',
        problemId: problem.id,
        problemTitle: problem.title,
        unitSubject: '生物' as const,
        unitKind: 'part' as const,
        unitPrompt,
        unitAnswer: keyword,
        unitTrap: '論述で同じ語を2回落とした',
        ...(problem.subjectPayload ? { unitSubjectPayload: { ...problem.subjectPayload, subject: '生物' as const } } : {}),
        unitFingerprint: smallUnitProposalFingerprint({ problemId: problem.id, unitPrompt, unitAnswer: keyword }),
      };
    }));
  }, [agentInboxHook]);

  // 地学で同じ軸の罠を2回踏んだら、罠だけの単位候補として候補箱へ（承認するまで本登録しない）
  const handleProposeAxisTrapUnits = useCallback((problem: MathProblem, traps: { trap: string; count: number }[]) => {
    const now = new Date().toISOString();
    const hash = (text: string) => {
      let h = 0;
      for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
      return Math.abs(h).toString(36);
    };
    agentInboxHook.addProposals(traps.map(({ trap, count }) => {
      const unitPrompt = `軸・凡例の罠だけ確認：${trap}`;
      return {
        id: `small-unit-earth-axis-trap-${problem.id}-${hash(trap)}`,
        kind: 'small-unit' as const,
        proposer: '読み始めピンの履歴',
        createdAt: now,
        status: 'pending' as const,
        reason: `同じ軸の罠を${count}回踏んだ`,
        problemId: problem.id,
        problemTitle: problem.title,
        unitSubject: '地学' as const,
        unitKind: 'axis-trap' as const,
        unitPrompt,
        unitAnswer: trap,
        unitTrap: trap,
        unitSubjectPayload: { subject: '地学' as const, axisTrap: trap },
        unitFingerprint: smallUnitProposalFingerprint({ problemId: problem.id, unitPrompt, unitAnswer: trap }),
      };
    }));
  }, [agentInboxHook]);

  // 化学・物理で同じ必須ピースを2回抜かしたら、そのピースだけの単位候補を候補箱へ（v25）
  const handleProposeMissedPieceUnits = useCallback((problem: MathProblem, missed: { unitId: string; piece: string; count: number; subject: '化学' | '物理'; kind?: string }[]) => {
    const now = new Date().toISOString();
    const hash = (text: string) => {
      let h = 0;
      for (let i = 0; i < text.length; i++) h = ((h << 5) - h + text.charCodeAt(i)) | 0;
      return Math.abs(h).toString(36);
    };
    agentInboxHook.addProposals(missed.map(({ piece, count, subject, kind }) => {
      const unitPrompt = `必須ピース「${piece}」を白紙で言える？`;
      return {
        id: `small-unit-missed-piece-${problem.id}-${hash(piece)}`,
        kind: 'small-unit' as const,
        proposer: '必須ピースの欠け',
        createdAt: now,
        status: 'pending' as const,
        reason: `同じ必須ピースを${count}回抜かした`,
        problemId: problem.id,
        problemTitle: problem.title,
        unitSubject: subject,
        ...(kind ? { unitKind: kind as never } : {}),
        unitPrompt,
        unitAnswer: piece,
        unitTrap: `必須ピース「${piece}」を抜かしやすい`,
        unitRequiredPieces: [piece, '落とし方'],
        unitFingerprint: smallUnitProposalFingerprint({ problemId: problem.id, unitPrompt, unitAnswer: piece }),
      };
    }));
  }, [agentInboxHook]);

  // エージェント提案の承認（v368〜）: 種類ごとに既存の反映経路へ渡す。
  // 解説は取り込み計画、ノートはノート提案の取り込み、講評・ミス記録は
  // 巡回ドキュメントへの追加、問題削除（v369〜）は通常の削除
  // （墓標＋一覧除去）。承認するまで本人のデータは変わらない。
  const handleApproveAgentProposal = useCallback(
    async (
      proposalId: string,
      mode?: 'overwrite' | 'asNew',
      ctx?: { problems: MathProblem[]; crossNotes: CrossProblemNote[] },
      adjustedFigure?: ProposalFigureRect | ProposalFigurePoint
    ): Promise<{ problems: MathProblem[]; crossNotes: CrossProblemNote[] } | undefined> => {
      const curProblems = ctx?.problems ?? problems;
      const curCrossNotes = ctx?.crossNotes ?? crossNotes;
      const done = (nextProblems: MathProblem[] = curProblems, nextCrossNotes: CrossProblemNote[] = curCrossNotes) => ({
        problems: nextProblems,
        crossNotes: nextCrossNotes,
      });
      const proposal = (agentInboxHook.inboxDoc?.proposals || []).find(
        (p) => p.id === proposalId
      );
      if (!proposal) return undefined;
      if (proposal.kind === 'explanation') {
        if (mode === 'overwrite') {
          const snapshotOk = await capturePreOperationSnapshot('解説上書き前');
          if (!snapshotOk) return;
        }
        const plans = planExplanationInboxImport(
          [toExplanationInboxItem(proposal)],
          { problems: curProblems, sources, folders, tags },
          {
            forceIds: mode === 'asNew' ? new Set([proposal.id]) : undefined,
            overwriteIds: mode === 'overwrite' ? new Set([proposal.id]) : undefined,
          }
        );
        const plan = plans[0];
        if (!plan) return;
        if (plan.action === 'apply') {
          const nextProblems = [plan.problem, ...curProblems];
          problemsState.saveProblems(nextProblems);
          agentInboxHook.setProposalStatus(proposal.id, 'applied', {
            appliedProblemId: plan.problem.id,
          });
          return done(nextProblems);
        } else if (plan.action === 'overwrite') {
          const nextProblems = curProblems.map((p) => (p.id === plan.problem.id ? plan.problem : p));
          problemsState.saveProblems(nextProblems);
          agentInboxHook.setProposalStatus(proposal.id, 'applied', {
            appliedProblemId: plan.problem.id,
          });
          return done(nextProblems);
        } else if (plan.action === 'already-applied') {
          agentInboxHook.setProposalStatus(proposal.id, 'applied', {
            appliedProblemId: plan.appliedProblemId,
          });
        } else if (plan.action === 'duplicate') {
          agentInboxHook.setProposalStatus(proposal.id, 'duplicate', {
            duplicateProblemId: plan.duplicateProblemId,
            duplicateTitle: plan.duplicateTitle,
          });
        } else {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: plan.reason,
          });
        }
        return done();
      }
      if (proposal.kind === 'note' && proposal.noteProposal) {
        const np = proposal.noteProposal;
        const now = new Date().toISOString();
        if (np.kind === 'new-note') {
          const newContent = proposalNewNoteContent(np);
          const { createdIds, saved } = await handleApplyProposalNotes([], [
            {
              title: np.targetTitle,
              content: newContent,
              relatedProblemIds: applyRelatedProblemChanges(
                [],
                np.addRelatedProblemIds || [],
                np.removeRelatedProblemIds || []
              ),
              bulletGroupLinks: applyGroupProblemLinkChanges(
                [],
                newContent,
                np.addGroupProblemLinks || [],
                np.removeGroupProblemLinks || [],
                { proposalId: np.id }
              ),
              recentProposalChanges: [buildProposalChangeRecord(np, np.lines, now)],
            },
          ]);
          if (!saved) return done();
          agentInboxHook.setProposalStatus(proposal.id, 'applied', {
            appliedNoteId: createdIds[0],
          });
          return done(curProblems, [
            {
              id: createdIds[0],
              title: np.targetTitle,
              content: newContent,
            } as CrossProblemNote,
            ...curCrossNotes,
          ]);
        }
        const target = findProposalTargetNote(np, curCrossNotes);
        if (!target) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: '対象のノートが見つかりません',
          });
          return;
        }
        if (isProposalConflicted(np, curCrossNotes)) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: 'ノートの現在の内容と競合しています',
          });
          return;
        }
        const nextContent = applyProposalToContent(np, target, np.lines);
        if (nextContent == null) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: 'ノートへ反映できませんでした',
          });
          return;
        }
        const updatedNote = {
              ...target,
              content: nextContent,
              relatedProblemIds: applyRelatedProblemChanges(
                target.relatedProblemIds,
                np.addRelatedProblemIds || [],
                np.removeRelatedProblemIds || []
              ),
              bulletGroupLinks: applyGroupProblemLinkChanges(
                target.bulletGroupLinks,
                nextContent,
                np.addGroupProblemLinks || [],
                np.removeGroupProblemLinks || [],
                { proposalId: np.id }
              ),
              noteComments: resolveNoteComments(
                target.noteComments,
                proposalNoteCommentIds(np),
                now,
                buildProposalResolution(np, np.lines, now)
              ),
              recentProposalChanges: appendNoteProposalChange(
                target.recentProposalChanges,
                buildProposalChangeRecord(np, np.lines, now)
              ),
              updatedAt: now,
            };
        const { saved } = await handleApplyProposalNotes([updatedNote], []);
        if (!saved) return done();
        agentInboxHook.setProposalStatus(proposal.id, 'applied', {
          appliedNoteId: target.id,
        });
        return done(
          curProblems,
          curCrossNotes.map((n) => (n.id === updatedNote.id ? updatedNote : n))
        );
      }
      if (proposal.kind === 'problem-delete' && proposal.problemId) {
        // 残す元問題と同じIDは決して消さない（整形でも弾くが二重に守る）
        if (proposal.keepProblemId && proposal.keepProblemId === proposal.problemId) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: '残す元問題と同じ問題は削除できません',
          });
          return;
        }
        const target = curProblems.find((pr) => pr.id === proposal.problemId);
        if (!target) {
          // 既に無い（本人が先に消した等）なら目的は達成済み
          agentInboxHook.setProposalStatus(proposal.id, 'applied', {
            appliedProblemId: proposal.problemId,
          });
          return;
        }
        const snapshotOk = await capturePreOperationSnapshot('問題削除前');
        if (!snapshotOk) return;
        handleDeleteProblem(proposal.problemId);
        agentInboxHook.setProposalStatus(proposal.id, 'applied', {
          appliedProblemId: proposal.problemId,
        });
        return done(curProblems.filter((pr) => pr.id !== proposal.problemId));
      }
      if (proposal.kind === 'problem-fix') {
        const result = applyProblemFix(curProblems, proposal);
        if (!result.ok) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: (result as { reason: string }).reason,
          });
          return;
        }
        const snapshotOk = await capturePreOperationSnapshot('問題文修正前');
        if (!snapshotOk) return;
        const nextProblems = curProblems.map((pr) =>
          pr.id === result.problem.id ? result.problem : pr
        );
        problemsState.saveProblems(nextProblems);
        agentInboxHook.setProposalStatus(proposal.id, 'applied', {
          appliedProblemId: result.problem.id,
        });
        return done(nextProblems);
      }
      if (proposal.kind === 'problem-meta') {
        const result = applyProblemMeta(curProblems, proposal, sources, folders, tags);
        if (!result.ok) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: (result as { reason: string }).reason,
          });
          return;
        }
        const nextProblems = curProblems.map((pr) =>
          pr.id === result.problem.id ? result.problem : pr
        );
        problemsState.saveProblems(nextProblems);
        agentInboxHook.setProposalStatus(proposal.id, 'applied', {
          appliedProblemId: result.problem.id,
        });
        return done(nextProblems);
      }
      if (proposal.kind === 'small-unit' && proposal.problemId && proposal.unitPrompt && proposal.unitAnswer) {
        const target = curProblems.find((pr) => pr.id === proposal.problemId);
        if (!target) {
          agentInboxHook.setProposalStatus(proposal.id, 'error', {
            errorReason: '問題が見つかりません',
          });
          return done();
        }
        const unitId = `unit_${proposal.id}`;
        const fingerprint = proposal.unitFingerprint || smallUnitProposalFingerprint(proposal);
        const already = (target.smallUnits || []).some(
          (u) => !u.deletedAt && (u.id === unitId ||
            smallUnitProposalFingerprint({ problemId: target.id, unitPrompt: u.prompt, unitAnswer: u.answer }) === fingerprint),
        );
        if (already) {
          // 承認済み単位は上書きしない
          agentInboxHook.setProposalStatus(proposal.id, 'duplicate', {
            duplicateProblemId: target.id,
            duplicateTitle: target.title,
          });
          return done();
        }
        const now = new Date().toISOString();
        const rect = sanitizeProposalFigureRect(adjustedFigure) || proposal.figureRect;
        const readingStartPin = sanitizeReadingStartPin(adjustedFigure) || proposal.readingStartPin;
        // 生物・地学で図から切る単位は、解けなかった問題の図からだけ（v29）。
        // 条件を満たさない候補は承認待ちのまま理由を出し、解いてから再承認できる。
        const figureGate = figureSmallUnitApproval({
          subject: proposal.unitSubject || problemSubject(target),
          kind: proposal.unitKind,
          hasFigureRect: Boolean(rect),
          hasReadingStartPin: Boolean(readingStartPin),
          problem: target,
          hasMistakeRecord: mistakeRecordsHook.records.some((r) => r.problemId === target.id)
            || selectedMistakesHook.records.some((r) => r.problemId === target.id),
          sourceMistakeId: proposal.sourceMistakeId,
        });
        if (!figureGate.ok) {
          agentInboxHook.setProposalStatus(proposal.id, 'pending', {
            errorReason: figureGate.reason,
          });
          return done();
        }
        const nextProblem: MathProblem = {
          ...target,
          smallUnits: [
            ...(target.smallUnits || []),
            {
              id: unitId,
              parentProblemId: target.id,
              prompt: proposal.unitPrompt,
              answer: proposal.unitAnswer,
              trap: proposal.unitTrap || '',
              status: 'unseen' as const,
              ...(proposal.unitSubject ? { subject: proposal.unitSubject } : {}),
              ...(proposal.unitKind ? { kind: proposal.unitKind } : {}),
              ...(proposal.unitDirection ? { direction: proposal.unitDirection } : {}),
              ...(proposal.unitSubjectPayload ? { subjectPayload: proposal.unitSubjectPayload } : {}),
              ...(readingStartPin ? { readingStartPin } : {}),
              ...(rect ? { figureRect: rect } : {}),
              ...(proposal.unitRequiredPieces ? { requiredPieces: proposal.unitRequiredPieces } : {}),
              ...(proposal.unitGuidanceOrder ? { guidanceOrder: proposal.unitGuidanceOrder } : {}),
              ...(proposal.unitConditionChange ? { conditionChange: proposal.unitConditionChange } : {}),
              createdAt: now,
              updatedAt: now,
            },
          ],
          ...(rect
            ? {
                figureMasks: [
                  ...(target.figureMasks || []),
                  { id: `mask_${proposal.id}`, ...rect, createdAt: now, updatedAt: now },
                ],
              }
            : {}),
          updatedAt: now,
        };
        const nextProblems = curProblems.map((pr) => (pr.id === target.id ? nextProblem : pr));
        problemsState.saveProblems(nextProblems);
        agentInboxHook.setProposalStatus(proposal.id, 'applied', { appliedProblemId: target.id });
        return done(nextProblems);
      }
      if (proposal.kind === 'review' && proposal.recordId && proposal.body) {
        musePatrolHook.addRecordComment(
          proposal.recordId,
          proposal.body,
          'muse',
          proposal.problemId
            ? { problemId: proposal.problemId, problemTitle: proposal.problemTitle }
            : undefined,
          proposal.related
        );
        agentInboxHook.setProposalStatus(proposal.id, 'applied');
        return done();
      }
      if (proposal.kind === 'mistake' && proposal.problemId && proposal.body) {
        musePatrolHook.addProblemNote(
          proposal.problemId,
          proposal.body,
          'muse',
          proposal.problemTitle,
          proposal
        );
        agentInboxHook.setProposalStatus(proposal.id, 'applied');
        return done();
      }
      return done();
    },
    // capturePreOperationSnapshot は後方で定義される安定したコールバック
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentInboxHook.inboxDoc, problems, sources, folders, tags, crossNotes, handleApplyProposalNotes, handleDeleteProblem, mistakeRecordsHook.records, selectedMistakesHook.records]
  );
  // まとめて承認（v384〜）: 種類ごと／全体のどちらでも、1件ずつ順に
  // 反映し、問題・ノートの最新状態を引き継ぐ（後続が前を上書きしない）。
  // 重複確認待ちの解説は「既存を上書き」として承認する。失敗した提案は
  // エラー表示のまま残り、残りの承認は続ける。
  const handleApproveAgentProposals = useCallback(
    async (proposalIds: string[]) => {
      let ctx: { problems: MathProblem[]; crossNotes: CrossProblemNote[] } = {
        problems,
        crossNotes,
      };
      for (const id of proposalIds) {
        const proposal = (agentInboxHook.inboxDoc?.proposals || []).find((p) => p.id === id);
        if (!proposal) continue;
        const mode =
          proposal.kind === 'explanation' && proposal.status === 'duplicate'
            ? ('overwrite' as const)
            : undefined;
        const next = await handleApproveAgentProposal(id, mode, ctx);
        if (next) ctx = next;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentInboxHook.inboxDoc, problems, crossNotes, handleApproveAgentProposal]
  );
  const handleRejectAgentProposal = useCallback(
    (proposalId: string) => {
      agentInboxHook.setProposalStatus(proposalId, 'rejected');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentInboxHook.inboxDoc]
  );
  // 7h3. Exercise Reservations Hook (演習の予約ボックス: メモ用・実戦用)
  const reservationsHook = useExerciseReservations({
    onSaved: () => {
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
  });
  const memoReservationProblemIds = useMemo(
    () =>
      new Set(
        (reservationsHook.doc?.items || []).filter((it) => it.kind === 'memo').map((it) => it.problemId)
      ),
    [reservationsHook.doc]
  );
  const examReservationProblemIds = useMemo(
    () =>
      new Set(
        (reservationsHook.doc?.items || []).filter((it) => it.kind === 'exam').map((it) => it.problemId)
      ),
    [reservationsHook.doc]
  );
  const singleReservationProblemIds = useMemo(
    () =>
      new Set(
        (reservationsHook.doc?.items || []).filter((it) => it.kind === 'single').map((it) => it.problemId)
      ),
    [reservationsHook.doc]
  );
  // 「次にどうする？」窓（問題詳細・ミス記録画面・定石カード集・おすすめで共用する1つのダイアログ。
  // 旧「復習に入れる」窓の後継で、行き先はメモ予約／実戦予約／復習ボックス／そのまま）
  const handleAddToOwnReview = useCallback((problem: { id: string }) => {
    setOwnReviewTarget({ problemId: problem.id });
  }, []);
  // 問題一覧・検索ピッカーからIDだけで「次にどうする？」窓を開く（安定化した関数。
  // その場で作る関数をカードへ渡すとメモ化が崩れるため v138 の教訓で固定する）
  const handleNextActionById = useCallback((id: string) => {
    setOwnReviewTarget({ problemId: id });
  }, []);
  // 単問演習への直接ジャンプ。別問題が進行中なら勝手に上書きせず確認し、
  // 替える時だけタイマーを初期化して手書き消去を単問タブへ伝える。
  const singleStartInFlightRef = useRef(false);
  const problemsForSingleRef = useRef(problems);
  problemsForSingleRef.current = problems;
  const handleStartSingleExercise = useCallback(
    async (
      problemId: string,
      options?: { preserveSettings?: boolean }
    ): Promise<boolean> => {
      if (singleStartInFlightRef.current) return false;
      const current = loadActiveSingleExerciseSession();
      if (current?.problemId === problemId) {
        setVisitedExerciseSingle(true);
        setExerciseMode('single');
        setActiveTab('memoExercise');
        setSingleExerciseLaunch({ problemId, nonce: Date.now() });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return true;
      }
      singleStartInFlightRef.current = true;
      try {
        if (current) {
          const currentTitle =
            problemsForSingleRef.current.find((p) => p.id === current.problemId)?.title ||
            '今の問題';
          const nextTitle =
            problemsForSingleRef.current.find((p) => p.id === problemId)?.title || '選んだ問題';
          const ok = await confirmDialog({
            title: '1問演習の問題を替えますか？',
            message: `今は「${currentTitle}」で1問演習中です。「${nextTitle}」に替えると、今のタイマーとこの端末の手書きは消えます。取り込み済みの1問の記録は残ります。`,
            confirmText: '替える',
            cancelText: 'やめる',
            danger: true,
          });
          if (!ok) return false;
        }
        const preserve = !!options?.preserveSettings && !!current;
        const session = createSingleExerciseSession(
          problemId,
          preserve ? current.filterSnapshot : loadLastSingleExerciseFilter()
        );
        if (preserve) {
          // 種別と抽選条件は引き継ぐが、時間は新しい単問演習としてデフォルトへ戻す
          // （答案20分・メモ3分。本人指定 2026-12-22）。
          session.mode = current.mode;
          session.durationMinutes = SINGLE_EXERCISE_DEFAULT_DURATIONS[current.mode];
        }
        saveActiveSingleExerciseSession(session);
        saveSingleExerciseTimerState({
          durationMinutes: session.durationMinutes,
          remainingSeconds: session.durationMinutes * 60,
          status: 'idle',
          targetEndTime: null,
        });
        setVisitedExerciseSingle(true);
        setExerciseMode('single');
        setActiveTab('memoExercise');
        setSingleExerciseLaunch({
          problemId,
          nonce: Date.now(),
          replace: !!current,
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return true;
      } finally {
        singleStartInFlightRef.current = false;
      }
    },
    []
  );
  const handleStartSingleExerciseById = useCallback(
    (id: string) => {
      void handleStartSingleExercise(id);
    },
    [handleStartSingleExercise]
  );
  // 予約ボックス・復習ボックスのどれかに登録済みの問題ID（カードの印用）
  const nextActionRegisteredIds = useMemo(
    () =>
      new Set<string>([
        ...memoReservationProblemIds,
        ...examReservationProblemIds,
        ...singleReservationProblemIds,
        ...ownReviewProblemIds,
      ]),
    [memoReservationProblemIds, examReservationProblemIds, singleReservationProblemIds, ownReviewProblemIds]
  );
  // 決めた行き先の中身（「次にどうする」ボタンの文言用。v256〜）
  const nextActionDecisions = useMemo<NextActionDecisionMap>(() => {
    const map: NextActionDecisionMap = new Map();
    const ensure = (id: string) => {
      let d = map.get(id);
      if (!d) { d = { memo: false, exam: false, review: false, single: false }; map.set(id, d); }
      return d;
    };
    for (const id of memoReservationProblemIds) ensure(id).memo = true;
    for (const id of examReservationProblemIds) ensure(id).exam = true;
    for (const id of singleReservationProblemIds) ensure(id).single = true;
    for (const id of ownReviewProblemIds) ensure(id).review = true;
    return map;
  }, [memoReservationProblemIds, examReservationProblemIds, singleReservationProblemIds, ownReviewProblemIds]);
  // 巡回の問題ごと書き込み（ミス記録画面の表示用）
  const museProblemNotesByProblem = useMemo(
    () => groupMuseProblemNotesByProblemId(musePatrolHook.doc),
    [musePatrolHook.doc]
  );
  // 巡回ダッシュボード（v126）のバッジ用: ミス記録（選択式＋実戦）がある問題IDの集合
  const museDashboardMistakeProblemIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of selectedMistakesHook.records) if (r.problemId) set.add(r.problemId);
    for (const r of mistakeRecordsHook.records) if (r.problemId) set.add(r.problemId);
    return set;
  }, [selectedMistakesHook.records, mistakeRecordsHook.records]);
  const museDashboardStuckProblemIds = useMemo(
    () => new Set(stuckMemosByProblem.keys()),
    [stuckMemosByProblem]
  );
  const handleWriteStuckMemo = useCallback((problem: { id: string }, source: StuckMemoSource) => {
    setStuckMemoTarget({ problemId: problem.id, source });
  }, []);
  // ID版も依存なしで固定する。以前は problems.find の存在確認のために
  // 依存 [problems] が付いていて、問題データが差し替わるたびに同一性が変わり、
  // これを包む handleAddToReviewManual 経由で ProblemCardItem のメモ化が
  // 全カード分落ちていた（診断ログ cb.onAddToReview 5,202件 = 1,734枚 x 3回。
  // v171 で修正）。呼び出し元は表示中のカードや詳細画面なので対象は必ず存在する。
  const handleWriteStuckMemoById = useCallback(
    (id: string, source: StuckMemoSource = 'manual') => {
      setStuckMemoTarget({ problemId: id, source });
    },
    []
  );

  // 7b. 添削記録の状態・読み直し・保存（v151で useCorrectionRecords に集約。Issue #26 第3段-2）
  const { correctionRecords, setCorrectionRecords, correctionRecordsRef } = useCorrectionRecords();
  // 問題一覧の記録絞り込み用: 記録の種類ごとの問題ID集合（v255）
  const catalogRecordProblemIds = useMemo(() => {
    const mistake = new Set<string>();
    for (const r of selectedMistakesHook.records) if (r.problemId) mistake.add(r.problemId);
    const realMistake = new Set<string>();
    for (const r of mistakeRecordsHook.records) if (r.problemId) realMistake.add(r.problemId);
    const sideMemo = new Set<string>();
    for (const r of sideMemosHook.records) if (r.problemId) sideMemo.add(r.problemId);
    const exercised = new Set<string>();
    for (const r of correctionRecords) {
      for (const pid of r.problemIds || []) exercised.add(pid);
      for (const sec of r.sections || []) if (sec.problemId) exercised.add(sec.problemId);
    }
    return { mistake, realMistake, sideMemo, exercised };
  }, [selectedMistakesHook.records, mistakeRecordsHook.records, sideMemosHook.records, correctionRecords]);
  // タブバーの並び順（ユーザー設定。localStorage + Gist ui_settings.json で同期）
  const [tabOrder, setTabOrder] = useState<string[]>(() => loadTabOrder());
  const [tabOrderUpdatedAt, setTabOrderUpdatedAt] = useState<string>(() => loadTabOrderUpdatedAt());
  // 診断パネルの開閉（v148: 起動ボタンを下タブ「その他」シートへ移したため、開く操作は BottomNav から受ける）
  const tabOrderUpdatedAtRef = useRef(tabOrderUpdatedAt);
  tabOrderUpdatedAtRef.current = tabOrderUpdatedAt;
  const handleTabOrderChange = useCallback((next: string[]) => {
    const clean = sanitizeTabOrder(next);
    const now = new Date().toISOString();
    setTabOrder(clean);
    setTabOrderUpdatedAt(now);
    saveTabOrder(clean, now);
    gistSyncRef.current?.triggerDebouncedAutoSync();
  }, []);
  // タブの表示/非表示（問題解説は固定で常時表示。更新時刻は並び順と共通）
  const [hiddenTabs, setHiddenTabs] = useState<string[]>(() => loadHiddenTabs());
  const handleHiddenTabsChange = useCallback(
    (next: string[]) => {
      const clean = sanitizeHiddenTabs(next);
      const now = new Date().toISOString();
      setHiddenTabs(clean);
      saveHiddenTabs(clean);
      setTabOrderUpdatedAt(now);
      saveTabOrder(tabOrder, now);
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
    [tabOrder]
  );
  // 下タブバーに出すタブ（ユーザーが選ぶ。更新時刻は並び順と共通で ui_settings として同期）
  const [bottomBarTabs, setBottomBarTabs] = useState<string[]>(() => loadBottomBarTabs());
  const handleBottomBarTabsChange = useCallback(
    (next: string[]) => {
      const clean = sanitizeBottomBarTabs(next);
      const now = new Date().toISOString();
      setBottomBarTabs(clean);
      saveBottomBarTabs(clean);
      setTabOrderUpdatedAt(now);
      saveTabOrder(tabOrder, now);
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
    [tabOrder]
  );
  // 表示中のタブが非表示にされたら、固定タブ（問題解説）へ戻す
  useEffect(() => {
    if (hiddenTabs.includes(primaryTabFor(activeTab))) handleTabChange('materials');
  }, [hiddenTabs, activeTab, handleTabChange]);
  // 復習の新規上限（5/10/20）。タブ並び順と共通の更新時刻で ui_settings として同期する
  const [reviewNewLimit, setReviewNewLimit] = useState<number>(() => loadReviewNewLimit());
  const handleReviewNewLimitChange = useCallback(
    (next: number) => {
      const clean = sanitizeReviewNewLimit(next);
      const now = new Date().toISOString();
      setReviewNewLimit(clean);
      saveReviewNewLimit(clean);
      setTabOrderUpdatedAt(now);
      saveTabOrder(tabOrder, now);
      gistSyncRef.current?.triggerDebouncedAutoSync();
    },
    [tabOrder]
  );
  // 「今日の復習」: 作り替え後は巡回のおすすめが中心（ホームのカードと
  // タブのバッジは、おすすめの件数を出す）。機械キューは使わない。
  const recommendationCount = musePatrolHook.doc?.recommendations.length ?? 0;
  // 小さい単位の件数（ホームには件数だけ。選出は復習タブと同じ純関数）
  const todayProblemIds = new Set<string>([
    ...(musePatrolHook.doc?.recommendations || []).map((r) => r.problemId),
    ...Array.from(ownReviewProblemIds),
  ]);
  const smallUnitReviewCount = selectSmallUnitsForReview(problems, 20, new Date(), { allowedProblemIds: todayProblemIds }).length;

  // 「前回の問題」: 問題解説タブで表示していた問題を端末内に覚えておき、
  // ホームから1タップで戻れるようにする（v59 で開いたら必ずホームになった
  // 副作用で、読みの続きが分からなくなったことへの対処）。
  // 端末ごとの読み位置なので Gist 同期はせず localStorage のみに保存する。
  // 記録は「問題解説タブで問題が表示されている間」だけ行う：起動直後は
  // 先頭の問題が自動でアクティブになるが、それは「開いた」うちに入れない
  // （起動のたびに前回の問題が先頭の問題で上書きされてしまうため）。
  const [lastOpenedProblemId, setLastOpenedProblemId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_OPENED_PROBLEM_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (activeTab !== 'problems' || !activeProblemId) return;
    setLastOpenedProblemId(activeProblemId);
    try {
      localStorage.setItem(LAST_OPENED_PROBLEM_STORAGE_KEY, activeProblemId);
    } catch {}
  }, [activeTab, activeProblemId]);
  // 保存した ID の問題がもう存在しない（削除された）場合はカードを出さない
  const lastOpenedProblem = useMemo(
    () =>
      lastOpenedProblemId
        ? problems.find((p) => p.id === lastOpenedProblemId) ?? null
        : null,
    [problems, lastOpenedProblemId]
  );
  const handleOpenLastProblem = useCallback(() => {
    if (!lastOpenedProblem) return;
    setActiveProblemId(lastOpenedProblem.id);
    setActiveTab('problems');
    scrollToProblem();
  }, [lastOpenedProblem, setActiveProblemId, scrollToProblem]);
  // 問題カードの「ミスりそう」バッジ用ラベル（現在有効な判定だけ）
  const mistakeRiskLabels = useMemo(
    () => buildMistakeRiskLabelMap(problems, mistakeJudgmentsHook.judgments, mistakePatternsHook.doc),
    [problems, mistakeJudgmentsHook.judgments, mistakePatternsHook.doc]
  );
  // 問題詳細用: 表示中問題の現在有効な「ミスりそう」判定
  const activeMistakeJudgment = useMemo(() => {
    if (!activeProblemId || !mistakePatternsHook.doc) return null;
    const target = problems.find((p) => p.id === activeProblemId);
    if (!target) return null;
    const j = buildJudgmentIndex(mistakeJudgmentsHook.judgments).get(activeProblemId);
    return j && isMistakeJudgmentCurrent(j, target, mistakePatternsHook.doc) ? j : null;
  }, [activeProblemId, problems, mistakeJudgmentsHook.judgments, mistakePatternsHook.doc]);
  const handleSaveCorrectionRecord = useCallback(
    async (record: CorrectionRecord, photos: FilePayload[]): Promise<CorrectionSaveResult> => {
      let recordToSave = record;
      let finalStatus: CorrectionMediaStatus = record.mediaStatus;
      let mediaError: string | undefined;
      if (photos.length > 0) {
        const token = getStoredGistToken();
        const gistId = getStoredPhotoGistId() || getStoredGistId();
        if (token && gistId) {
          try {
            await uploadCorrectionMediaWithRecovery(token, gistId, record.id, photos);
            finalStatus = 'synced';
            clearLocalCorrectionMedia(record.id);
          } catch (err) {
            console.warn('[Correction] Media upload failed, falling back to local storage:', err);
            mediaError = err instanceof Error ? err.message : String(err);
            const savedLocally = saveLocalCorrectionMedia(record.id, photos);
            if (!savedLocally) {
              console.warn('[Correction] Local media fallback also failed; photos are not stored anywhere.');
              notifySaveFailure('添削写真の保存', async () =>
                saveLocalCorrectionMedia(record.id, photos)
              );
            }
            finalStatus = savedLocally ? 'failed' : 'failed-lost';
          }
        } else {
          // ローカル保存が失敗（容量超過など）したのに「端末に保存済み」と
          // 記録しないよう、戻り値を見て失敗なら 'failed' にする
          const savedLocally = saveLocalCorrectionMedia(record.id, photos);
          if (!savedLocally) {
            notifySaveFailure('添削写真の保存', async () =>
              saveLocalCorrectionMedia(record.id, photos)
            );
          }
          finalStatus = savedLocally ? 'local-only' : 'failed-lost';
        }
        recordToSave = { ...record, mediaStatus: finalStatus, updatedAt: new Date().toISOString() };
      }
      setCorrectionRecords((prev) => upsertCorrectionRecord(prev, recordToSave));
      gistSyncRef.current?.triggerDebouncedAutoSync();
      return { status: finalStatus, mediaError };
    },
    []
  );

  const handleDeleteCorrectionRecord = useCallback((record: CorrectionRecord) => {
    // 墓標を残してから消す（同期の合体で別端末のコピーから復活しないように）
    recordLocalDeletedCorrectionRecordId(record.id);
    clearLocalCorrectionMedia(record.id);
    setCorrectionRecords((prev) => prev.filter((r) => r.id !== record.id));
    gistSyncRef.current?.triggerDebouncedAutoSync();
  }, []);

  // 写真読み込みの詳細版（v315）: 保管庫では失敗理由（写真用Gist未接続／
  // Gistに写真が無い／取得失敗）を出し分けるため、理由も一緒に返す。
  const handleLoadCorrectionPhotosDetailed = useCallback(
    async (record: CorrectionRecord): Promise<CorrectionPhotoLoadResult> => {
      const local = loadLocalCorrectionMedia(record.id);
      if (local) return { photos: local };
      const token = getStoredGistToken();
      const gistId = getStoredPhotoGistId() || getStoredGistId();
      if (!token || !gistId) return { photos: null, failure: 'not-connected' };
      // v413: 写真専用Gistへ移った後も、古いGistにある写真を取り残さない。
      const legacyGistId = getStoredGistId();
      const candidates = [gistId, ...(legacyGistId && legacyGistId !== gistId ? [legacyGistId] : [])];
      let lastError: unknown = null;
      for (const candidate of candidates) {
        try {
          const photos = await fetchCorrectionMediaFile(token, candidate, record.id);
          if (photos && photos.length > 0) return { photos };
        } catch (err) {
          lastError = err;
        }
      }
      if (lastError) {
        console.warn('[Correction] Media fetch failed:', lastError);
        return { photos: null, failure: 'fetch-error' };
      }
      return { photos: null, failure: 'not-found' };
    },
    []
  );

  const handleLoadCorrectionPhotos = useCallback(
    async (record: CorrectionRecord): Promise<FilePayload[] | null> =>
      (await handleLoadCorrectionPhotosDetailed(record)).photos,
    [handleLoadCorrectionPhotosDetailed]
  );

  /** 写真を1枚だけ削除する: 実データ（ローカル予備 or Gist のメディアファイル）からも取り除いてから、レコードの参照を外す */
  const handleDeleteCorrectionPhoto = useCallback(
    async (record: CorrectionRecord, photoIndex: number): Promise<boolean> => {
      const photos = await handleLoadCorrectionPhotos(record);
      if (!photos || photoIndex < 0 || photoIndex >= photos.length) return false;
      const remaining = photos.filter((_, i) => i !== photoIndex);
      const local = loadLocalCorrectionMedia(record.id);
      try {
        if (local) {
          // ローカル予備が読み込み元なら、そちらを書き換える
          if (remaining.length > 0) saveLocalCorrectionMedia(record.id, remaining);
          else clearLocalCorrectionMedia(record.id);
        } else {
          const token = getStoredGistToken();
          const gistId = getStoredPhotoGistId() || getStoredGistId();
          if (!token || !gistId) return false;
          await uploadCorrectionMediaWithRecovery(token, gistId, record.id, remaining);
        }
      } catch (err) {
        console.warn('[Correction] Photo delete failed:', err);
        return false;
      }
      const media = record.media.filter((_, i) => i !== photoIndex);
      const next: CorrectionRecord = {
        ...record,
        media,
        mediaStatus: media.length === 0 ? 'none' : record.mediaStatus,
        updatedAt: new Date().toISOString(),
      };
      setCorrectionRecords((prev) => upsertCorrectionRecord(prev, next));
      gistSyncRef.current?.triggerDebouncedAutoSync();
      return true;
    },
    [handleLoadCorrectionPhotos]
  );

  // この端末だけに残っている保管庫写真（v315）: 同期パネルの
  // 「保管庫の写真用Gist接続」から後から送れるようにする。
  const localOnlyPhotoCount = useMemo(
    () =>
      selectLocalOnlyCorrectionMediaRecords(
        correctionRecords,
        (id) => loadLocalCorrectionMedia(id) !== null
      ).length,
    [correctionRecords]
  );

  const handleUploadLocalOnlyPhotos = useCallback(
    async (
      onProgress?: (done: number, total: number) => void
    ): Promise<{ sent: number; failed: number; error?: string }> => {
      const token = getStoredGistToken();
      const gistId = getStoredPhotoGistId() || getStoredGistId();
      const targets = selectLocalOnlyCorrectionMediaRecords(
        correctionRecordsRef.current,
        (id) => loadLocalCorrectionMedia(id) !== null
      );
      if (!token || !gistId) {
        return { sent: 0, failed: targets.length, error: '写真用Gistが未接続です（トークンまたはGist IDがありません）' };
      }
      // v412: 送る前に送り先Gistを確認する。接続できても送り先が違う／
      // 読めない場合に、理由をそのまま画面へ返すため。
      try {
        await fetchGistMetadata(token, gistId);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // 404は送信時の探し直し（v413）で回復できるので、ここでは止めない。
        if (!message.includes('未検出') && !message.includes('404')) {
          return {
            sent: 0,
            failed: targets.length,
            error: `送り先Gist（${gistId.slice(0, 10)}...）を確認できませんでした: ${message}`,
          };
        }
      }
      let firstError: string | undefined;
      let sent = 0;
      let failed = 0;
      const sentIds = new Set<string>();
      for (const record of targets) {
        const photos = loadLocalCorrectionMedia(record.id);
        if (!photos) {
          failed += 1;
        } else {
          try {
            await uploadCorrectionMediaWithRecovery(token, gistId, record.id, photos);
            clearLocalCorrectionMedia(record.id);
            sentIds.add(record.id);
            sent += 1;
          } catch (err) {
            // 失敗分はローカルコピーを残す（次にまた送れる）
            console.warn('[Correction] Local-only media upload failed:', err);
            if (!firstError) {
              firstError = err instanceof Error ? err.message : String(err);
            }
            failed += 1;
          }
        }
        onProgress?.(sent + failed, targets.length);
      }
      if (sentIds.size > 0) {
        const now = new Date().toISOString();
        setCorrectionRecords((prev) =>
          prev.map((r) =>
            sentIds.has(r.id) ? { ...r, mediaStatus: 'synced' as const, updatedAt: now } : r
          )
        );
        gistSyncRef.current?.triggerDebouncedAutoSync();
      }
      return { sent, failed, error: firstError };
    },
    [correctionRecordsRef, setCorrectionRecords]
  );

  // 本番セットのメモ評価の分離（2026-11-22 ユーザー決定: 案1）:
  // 本番レコードにメモ評価が残っていたら、メモの保管庫の別レコードへ自動で分ける。
  // 決定的ID＋冪等な純関数で分けるので、複数端末で同時に動いても二重にならない。
  const memoSplitAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const targets = correctionRecords.filter(
      (r) => r.kind === 'exam-set' && !r.memoRecordId && examRecordHasMemoData(r)
    );
    for (const exam of targets) {
      const attemptKey = `${exam.id}::${exam.updatedAt}`;
      if (memoSplitAttemptedRef.current.has(attemptKey)) continue;
      memoSplitAttemptedRef.current.add(attemptKey);
      void (async () => {
        const now = new Date().toISOString();
        const existingMemo =
          correctionRecordsRef.current.find((r) => r.id === examMemoRecordId(exam.id)) || null;
        const hasMemoPhotos = exam.media.some((m) => m.group === 'memo');
        if (hasMemoPhotos) {
          const photos = await handleLoadCorrectionPhotos(exam);
          if (photos && photos.length >= exam.media.length) {
            const split = splitExamMemoRecord(exam, existingMemo, now, true);
            if (!split) return;
            const memoIdxSet = new Set(
              exam.media.map((m, i) => (m.group === 'memo' ? i : -1)).filter((i) => i >= 0)
            );
            const memoPhotos = photos.filter((_, i) => memoIdxSet.has(i));
            const restPhotos = photos.filter((_, i) => !memoIdxSet.has(i));
            await handleSaveCorrectionRecord(split.memoRecord, memoPhotos);
            if (restPhotos.length > 0) {
              await handleSaveCorrectionRecord(split.examRecord, restPhotos);
            } else {
              // 本番側の写真が全部メモ側へ移った: メディアファイルを空にして参照と揃える
              const local = loadLocalCorrectionMedia(exam.id);
              if (local) {
                clearLocalCorrectionMedia(exam.id);
              } else {
                const token = getStoredGistToken();
                const gistId = getStoredPhotoGistId() || getStoredGistId();
                if (token && gistId) {
                  try {
                    await uploadCorrectionMediaWithRecovery(token, gistId, exam.id, []);
                  } catch (err) {
                    console.warn('[Correction] Media clear after memo split failed:', err);
                  }
                }
              }
              await handleSaveCorrectionRecord(split.examRecord, []);
            }
            return;
          }
          // 写真の実データを読めなかったら、参照は本番側に残したまま本文だけ分ける
          const split = splitExamMemoRecord(exam, existingMemo, now, false);
          if (!split) return;
          await handleSaveCorrectionRecord(split.memoRecord, []);
          await handleSaveCorrectionRecord(split.examRecord, []);
          return;
        }
        const split = splitExamMemoRecord(exam, existingMemo, now, true);
        if (!split) return;
        await handleSaveCorrectionRecord(split.memoRecord, []);
        await handleSaveCorrectionRecord(split.examRecord, []);
      })();
    }
  }, [correctionRecords, handleLoadCorrectionPhotos, handleSaveCorrectionRecord]);

  /** 分けて保存した対のレコードを開く（本番保管庫⇔メモの保管庫） */
  const handleOpenLinkedCorrectionRecord = useCallback((record: CorrectionRecord) => {
    if (record.memoRecordId) {
      setVaultFocus({
        recordId: record.memoRecordId,
        problemId: record.problemIds[0] || '',
        nonce: Date.now(),
      });
      setVaultMode('memo');
      setActiveTab('vault');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (record.sourceExamRecordId) {
      setExamVaultFocus({
        recordId: record.sourceExamRecordId,
        problemId: record.problemIds[0] || '',
        nonce: Date.now(),
      });
      setVaultMode('exam');
      setActiveTab('vault');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);


  /** メモタブ等から保管庫タブを開く（問題指定時はその問題の最新レコードへフォーカス） */
  /** Museの短評などから、指定した記録の保管庫を開いてその問題の添削へフォーカスする */
  const handleOpenExplanationAnchor = useCallback(
    (problemId: string, anchor: ExplanationAnchor) => {
      setExplanationAnchorNotFound(null);
      setVaultJumpListOpen(false);
      setActiveProblemId(problemId);
      setActiveTab('problems');
      setExplanationAnchorRequest({ problemId, ...anchor, nonce: Date.now() });
    },
    [setActiveProblemId]
  );

  const handleOpenVaultPart = useCallback((recordId: string, problemId?: string) => {
    const rec = correctionRecordsRef.current.find((r) => r.id === recordId);
    if (!rec) return;
    if (rec.kind === 'exam-set') {
      setExamVaultFocus({ recordId, problemId, nonce: Date.now() });
      setVisitedVaultExam(true);
      setVaultMode('exam');
      setActiveTab('vault');
    } else if (rec.kind === 'single') {
      setSingleVaultFocus({ recordId, problemId, nonce: Date.now() });
      setVisitedVaultSingle(true);
      setVaultMode('single');
      setActiveTab('vault');
    } else {
      setVaultFocus({ recordId, problemId, nonce: Date.now() });
      setVaultMode('memo');
      setActiveTab('vault');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // 目印ジャンプの実行（v417）。解説が描かれるまで少し待って再試行する。
  // 引用→章見出しの順で探し、どちらも無ければ先頭を開いて明示する。
  useEffect(() => {
    const req = explanationAnchorRequest;
    if (!req || activeProblem?.id !== req.problemId) return;
    let cancelled = false;
    let tries = 0;
    const flash = (el: HTMLElement) => {
      const prevShadow = el.style.boxShadow;
      const prevTransition = el.style.transition;
      el.style.transition = 'box-shadow 0.3s ease';
      el.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.65)';
      setTimeout(() => {
        el.style.boxShadow = prevShadow;
        el.style.transition = prevTransition;
      }, 1800);
    };
    const attempt = () => {
      if (cancelled) return;
      // 解説の段階表示（v31）で畳んだ章へも飛べるよう全部開く
      requestExplanationOpenAll();
      tries += 1;
      const body = document.querySelector(
        `[data-explanation-body][data-problem-id="${req.problemId}"]`
      ) as HTMLElement | null;
      if (!body) {
        if (tries < 30) setTimeout(attempt, 120);
        return;
      }
      const resolved = resolveExplanationAnchor(activeProblem.analysisResult || '', req);
      if (resolved.status === 'not-found') {
        setExplanationAnchorNotFound(req.problemId);
        document
          .getElementById('active-problem-container')
          ?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
        setExplanationAnchorRequest(null);
        return;
      }
      const section = body.querySelector(
        `[data-mistake-section-index="${resolved.sectionIndex}"]`
      ) as HTMLElement | null;
      if (!section) {
        if (tries < 30) setTimeout(attempt, 120);
        return;
      }
      // 引用に一致する一番小さい要素まで寄せる（無ければ章の頭）
      let target: HTMLElement = section;
      const quoteNorm = normalizeAnchorText(req.explanationQuote || '');
      if (resolved.status === 'quote' && quoteNorm) {
        const fragment = quoteNorm.slice(0, 60);
        let best: HTMLElement | null = null;
        section.querySelectorAll('p, li, h3, h4, h5, blockquote, td').forEach((el) => {
          const text = normalizeAnchorText(el.textContent || '');
          if (text.includes(fragment) && (!best || text.length < normalizeAnchorText(best.textContent || '').length)) {
            best = el as HTMLElement;
          }
        });
        if (best) target = best;
      }
      target.style.scrollMarginTop = '84px';
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      flash(target);
      setExplanationAnchorRequest(null);
    };
    const t = setTimeout(attempt, 90);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explanationAnchorRequest, activeProblem?.id]);

  const handleOpenCorrectionVault = useCallback((problemId?: string) => {
    if (problemId) {
      const rec = correctionRecordsRef.current
        .filter((r) => r.kind === 'memo-exercise' && r.problemIds.includes(problemId))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      if (rec) setVaultFocus({ recordId: rec.id, problemId, nonce: Date.now() });
    }
    setVaultMode('memo');
    setActiveTab('vault');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);


  /** 本番セットタブ等から本番保管庫タブを開く（問題指定時はその問題の最新レコードへフォーカス） */
  const handleOpenExamVault = useCallback((problemId?: string) => {
    if (problemId) {
      const rec = correctionRecordsRef.current
        .filter((r) => r.kind === 'exam-set' && r.problemIds.includes(problemId))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      if (rec) setExamVaultFocus({ recordId: rec.id, problemId, nonce: Date.now() });
    }
    setVaultMode('exam');
    setActiveTab('vault');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  /** 単問演習等から単問の記録を開く（問題指定時はその問題の最新単問記録へフォーカス） */
  const handleOpenSingleVault = useCallback((problemId?: string) => {
    if (problemId) {
      const rec = correctionRecordsRef.current
        .filter((r) => r.kind === 'single' && r.problemIds.includes(problemId))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
      if (rec) setSingleVaultFocus({ recordId: rec.id, problemId, nonce: Date.now() });
    }
    setVisitedVaultSingle(true);
    setVaultMode('single');
    setActiveTab('vault');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  /** Q&Aログの追加・編集・削除など、レコード内容の更新（メディアには触らない） */
  const handleUpdateCorrectionRecord = useCallback((record: CorrectionRecord) => {
    setCorrectionRecords((prev) => upsertCorrectionRecord(prev, record));
    gistSyncRef.current?.triggerDebouncedAutoSync();
  }, []);

  // 演習の途中状態（メモ演習／本番セット）の同期ドキュメント（v151で useExerciseSessions に集約）
  const { exerciseSessions, setExerciseSessions, exerciseDocRef } = useExerciseSessions();

  // 7c. 自動ローカルバックアップ（世代スナップショット）
  // 最新の全コレクションを ref に保持し、取得ポイントから常に現在状態を複製できるようにする
  const autoBackupDataRef = useRef<AutoBackupSourceData | null>(null);
  autoBackupDataRef.current = {
    problems: problemsState.problems,
    tags,
    folders: foldersState.folders,
    crossNotes: crossNotesState.crossNotes,
    triggerCards,
    solutionThemes: solutionThemesState.themes,
    subconsciousMemos: subconsciousMemosHook.memos,
    correctionRecords,
    // ミス記録・付箋メモ・復習リスト・巡回ドキュメント等も世代に含める（v290）
    stuckEvents: stuckEventsHook.events,
    mistakeRecords: mistakeRecordsHook.records,
    selectedMistakes: selectedMistakesHook.records,
    sideMemos: sideMemosHook.records,
    mistakePatterns: mistakePatternsHook.doc,
    mistakeJudgments: mistakeJudgmentsHook.judgments,
    musePatrol: musePatrolHook.doc,
    stuckMemos: stuckMemosHook.doc,
    ownReview: ownReviewHook.doc,
    exerciseReservations: reservationsHook.doc,
    exerciseSessions,
    agentInbox: agentInboxHook.inboxDoc,
    agentTasks: agentInboxHook.tasksDoc,
    sources,
  };

  // 破壊的操作の直前に、現在状態のスナップショットを取る（A3: fail-closed）。
  // スナップショットが保存できるまで操作を進めず、失敗したら false を返して
  // 呼び出し側に中止させる。失敗は画面通知（再試行つき）でも知らせる。
  // ただし自動受信（options.auto）は例外: 合体で守られているので、保存に
  // 失敗しても受信を止めず、赤い通知も出さずログだけ残す（v228）。
  const capturePreOperationSnapshot = useCallback(
    async (
      reason: AutoBackupReason,
      options?: { auto?: boolean; optional?: boolean }
    ): Promise<boolean> => {
      const data = autoBackupDataRef.current;
      if (!data) return true;
      if (options?.auto) {
        try {
          await ensureAutoPullSnapshot(data);
        } catch (err) {
          console.warn(
            '[AutoBackup] Auto-pull snapshot failed; continuing merge:',
            err
          );
        }
        return true;
      }
      try {
        await ensurePreOperationSnapshot(reason, data);
        return true;
      } catch (err) {
        console.error('[AutoBackup] Pre-operation snapshot failed:', err);
        if (options?.optional) {
          // 統合・追加のように既存データを消さない操作では、事前
          // バックアップが取れなくても操作自体は進める（v376）。
          // 埋め込み表示など保存が使えない環境で取り込みが
          // 無言で中止されるのを防ぐ。
          return true;
        }
        notifySaveFailure('操作前の自動バックアップ', async () => {
          const retryData = autoBackupDataRef.current;
          if (!retryData) return false;
          try {
            await ensurePreOperationSnapshot(reason, retryData);
            return true;
          } catch {
            return false;
          }
        });
        return false;
      }
    },
    []
  );

  // 起動時：最後のスナップショットから24時間以上経過していれば1世代取る
  const startupAutoBackupDoneRef = useRef(false);
  useEffect(() => {
    if (!isInitialized || startupAutoBackupDoneRef.current) return;
    startupAutoBackupDoneRef.current = true;
    const timer = setTimeout(() => {
      const data = autoBackupDataRef.current;
      if (!data) return;
      void ensureStartupSnapshot(data).catch((err) => {
        console.warn('[AutoBackup] Startup snapshot failed:', err);
      });
    }, 3000);
    return () => clearTimeout(timer);
  }, [isInitialized]);

  // バックアップの追加コレクション（ミス記録・付箋メモ等、v290）の適用。
  // mode='overwrite' は項目がある時だけ置き換え（旧バックアップでは触らない）、
  // mode='merge' は既存の合体ロジックで統合する。
  const applyBackupExtraCollections = useCallback(
    (extra: BackupExtraCollections, mode: 'overwrite' | 'merge') => {
      const cur = autoBackupDataRef.current;
      if (extra.stuckEvents !== undefined) {
        stuckEventsHook.replaceEvents(
          mode === 'merge' ? mergeStuckEvents(cur?.stuckEvents || [], extra.stuckEvents) : extra.stuckEvents
        );
      }
      if (extra.mistakeRecords !== undefined) {
        mistakeRecordsHook.replaceRecords(
          mode === 'merge' ? mergeMistakeRecords(cur?.mistakeRecords || [], extra.mistakeRecords) : extra.mistakeRecords
        );
      }
      if (extra.selectedMistakes !== undefined) {
        selectedMistakesHook.replaceRecords(
          mode === 'merge' ? mergeSelectedMistakes(cur?.selectedMistakes || [], extra.selectedMistakes) : extra.selectedMistakes
        );
      }
      if (extra.sideMemos !== undefined) {
        sideMemosHook.replaceRecords(
          mode === 'merge' ? mergeSideMemos(cur?.sideMemos || [], extra.sideMemos) : extra.sideMemos
        );
      }
      if (extra.mistakePatterns !== undefined) {
        mistakePatternsHook.replaceDoc(
          mode === 'merge'
            ? mergeMistakePatternDocs(cur?.mistakePatterns ?? null, extra.mistakePatterns)
            : extra.mistakePatterns
        );
      }
      if (extra.mistakeJudgments !== undefined) {
        mistakeJudgmentsHook.replaceJudgments(
          mode === 'merge' ? mergeMistakeJudgments(cur?.mistakeJudgments || [], extra.mistakeJudgments) : extra.mistakeJudgments
        );
      }
      if (extra.musePatrol !== undefined) {
        musePatrolHook.replaceDoc(
          mode === 'merge' ? mergeMusePatrolDocs(cur?.musePatrol ?? null, extra.musePatrol) : extra.musePatrol
        );
      }
      if (extra.stuckMemos !== undefined) {
        stuckMemosHook.replaceDoc(
          mode === 'merge' ? mergeStuckMemoDocs(cur?.stuckMemos ?? null, extra.stuckMemos) : extra.stuckMemos
        );
      }
      if (extra.ownReview !== undefined) {
        ownReviewHook.replaceDoc(
          mode === 'merge' ? mergeOwnReviewDocs(cur?.ownReview ?? null, extra.ownReview) : extra.ownReview
        );
      }
      if (extra.exerciseReservations !== undefined) {
        reservationsHook.replaceDoc(
          mode === 'merge'
            ? mergeReservationDocs(cur?.exerciseReservations ?? null, extra.exerciseReservations)
            : extra.exerciseReservations
        );
      }
      if (extra.agentInbox !== undefined) {
        agentInboxHook.replaceInboxDoc(
          mode === 'merge'
            ? mergeAgentInboxDocs(cur?.agentInbox ?? null, extra.agentInbox)
            : extra.agentInbox
        );
      }
      if (extra.agentTasks !== undefined) {
        agentInboxHook.replaceTasksDoc(
          mode === 'merge'
            ? mergeAgentTasksDocs(cur?.agentTasks ?? null, extra.agentTasks)
            : extra.agentTasks
        );
      }
      if (extra.exerciseSessions !== undefined && extra.exerciseSessions) {
        const doc =
          mode === 'merge'
            ? mergeExerciseSyncDocs(cur?.exerciseSessions ?? null, extra.exerciseSessions)
            : extra.exerciseSessions;
        if (doc) {
          exerciseDocRef.current = doc;
          setExerciseSessions(doc);
          saveStoredExerciseSyncDoc(doc);
          if (applyExerciseSectionsToLocal(doc, ['memo', 'examSet', 'single'])) {
            window.dispatchEvent(new Event(EXERCISE_REMOTE_APPLIED_EVENT));
          }
        }
      }
      if (extra.sources !== undefined) {
        handleUpdateSources(
          mode === 'merge'
            ? Array.from(new Set([...(cur?.sources || []), ...extra.sources]))
            : extra.sources
        );
      }
      if (extra.correctionRecords !== undefined && mode === 'merge') {
        setCorrectionRecords((prev) => mergeCorrectionRecords(prev, extra.correctionRecords || []));
      }
    },
    [
      stuckEventsHook,
      mistakeRecordsHook,
      selectedMistakesHook,
      sideMemosHook,
      mistakePatternsHook,
      mistakeJudgmentsHook,
      musePatrolHook,
      stuckMemosHook,
      ownReviewHook,
      reservationsHook,
      agentInboxHook,
      exerciseDocRef,
      setExerciseSessions,
      handleUpdateSources,
      setCorrectionRecords,
    ]
  );

  // 自動バックアップからの復元：復元前に現在状態を「復元前」として自動保存してから適用する。
  // 復元前の控えが取れなければ復元を中止する（v290。以前は警告だけで進んでいた）。
  const handleRestoreAutoBackup = useCallback(
    async (restore: AutoBackupRestoreData): Promise<boolean> => {
      const currentData = autoBackupDataRef.current;
      if (currentData) {
        try {
          await createAutoSnapshot('復元前', currentData);
        } catch (err) {
          console.error('[AutoBackup] Pre-restore snapshot failed; aborting restore:', err);
          notifySaveFailure('復元前の自動バックアップ', async () => {
            const retryData = autoBackupDataRef.current;
            if (!retryData) return false;
            try {
              await createAutoSnapshot('復元前', retryData);
              return true;
            } catch {
              return false;
            }
          });
          return false;
        }
      }
      const { parsed } = restore;
      // 復元で消えるものに墓標を立て、他端末から復活しないようにする（v290）
      if (currentData) {
        recordRestoreTombstones(currentData, {
          problems: parsed.problems,
          crossNotes: parsed.crossNotes,
          solutionThemes: parsed.solutionThemes,
          triggerCards: parsed.triggerCards,
          subconsciousMemos: parsed.subconsciousMemos,
          correctionRecords: restore.correctionRecords,
          mistakeRecords: parsed.mistakeRecords,
          selectedMistakes: parsed.selectedMistakes,
          sideMemos: parsed.sideMemos,
          folders: parsed.folders,
        });
      }
      // 復元で中身が丸ごと入れ替わるため、差分送信用のハッシュ記録は
      // 無効化する（次回同期は全ファイル送信に戻る）。
      clearStoredFileHashes();
      handleImportOverwrite(parsed.problems, parsed.tags, parsed.crossNotes, parsed.folders);
      handleImportOverwriteTriggerCards(parsed.triggerCards || []);
      handleImportOverwriteSolutionThemes(parsed.solutionThemes || []);
      subconsciousMemosHook.importOverwriteMemos(parsed.subconsciousMemos || []);
      if (parsed.quickKeywords && parsed.quickKeywords.length > 0) {
        saveQuickKeywords(parsed.quickKeywords);
      }
      setCorrectionRecords(restore.correctionRecords || []);
      // 追加コレクションも復元する（旧世代に無い項目は触らない。v290）
      applyBackupExtraCollections(parsed, 'overwrite');
      // 端末内にローカル保持された添削メディアもスナップショット時点の状態へ戻す
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith(CORRECTION_MEDIA_LOCAL_KEY_PREFIX)) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((key) => localStorage.removeItem(key));
        Object.entries(restore.correctionMediaLocal || {}).forEach(([recordId, photos]) => {
          if (Array.isArray(photos) && photos.length > 0) {
            saveLocalCorrectionMedia(recordId, photos);
          }
        });
      } catch (err) {
        console.warn('[AutoBackup] Correction media restore failed:', err);
      }
      return true;
    },
    [
      handleImportOverwrite,
      handleImportOverwriteTriggerCards,
      handleImportOverwriteSolutionThemes,
      subconsciousMemosHook,
      setCorrectionRecords,
      applyBackupExtraCollections,
    ]
  );

  // 受信適用の直前に再合体するための、現在の端末状態の控え（v290）。
  // 合体結果が作られてから適用されるまでの間（控えスナップショットの
  // 待ち時間など）にタップ系の編集が入ると、古い合体結果の全置き換えで
  // 編集が巻き戻っていた。適用直前にこの最新状態と再合体してから適用する。
  const latestLocalPayloadRef = useRef<GistBackupPayload | null>(null);
  latestLocalPayloadRef.current = {
    version: 4,
    appName: '理科の箱',
    exportedAt: new Date().toISOString(),
    appVersion: '4.0.0',
    tags,
    sources,
    folders: foldersState.folders,
    problems: problemsState.problems,
    crossNotes: crossNotesState.crossNotes,
    triggerCards,
    solutionThemes: solutionThemesState.themes,
    subconsciousMemos: subconsciousMemosHook.memos,
    correctionRecords,
    tabOrder,
    hiddenTabs,
    bottomBarTabs,
    tabOrderUpdatedAt,
    reviewNewLimit,
    stuckEvents: stuckEventsHook.events,
    mistakeRecords: mistakeRecordsHook.records,
    selectedMistakes: selectedMistakesHook.records,
    sideMemos: sideMemosHook.records,
    mistakePatterns: mistakePatternsHook.doc,
    musePatrol: musePatrolHook.doc,
    stuckMemos: stuckMemosHook.doc,
    ownReview: ownReviewHook.doc,
    exerciseReservations: reservationsHook.doc,
    agentInbox: agentInboxHook.inboxDoc,
    agentTasks: agentInboxHook.tasksDoc,
    mistakeJudgments: mistakeJudgmentsHook.judgments,
    exerciseSessions,
    aiPromptData: getStoredAiPromptData(),
  };

  // 8. GitHub Gist Multi-Device Cloud Sync Hook
  const gistSync = useGistSync({
    problems: problemsState.problems,
    folders: foldersState.folders,
    crossNotes: crossNotesState.crossNotes,
    triggerCards,
    solutionThemes: solutionThemesState.themes,
    subconsciousMemos: subconsciousMemosHook.memos,
    correctionRecords,
    tabOrder,
    hiddenTabs,
    bottomBarTabs,
    tabOrderUpdatedAt,
    reviewNewLimit,
    stuckEvents: stuckEventsHook.events,
    mistakeRecords: mistakeRecordsHook.records,
    selectedMistakes: selectedMistakesHook.records,
    sideMemos: sideMemosHook.records,
    mistakePatterns: mistakePatternsHook.doc,
    musePatrol: musePatrolHook.doc,
    stuckMemos: stuckMemosHook.doc,
    ownReview: ownReviewHook.doc,
    exerciseReservations: reservationsHook.doc,
    agentInbox: agentInboxHook.inboxDoc,
    agentTasks: agentInboxHook.tasksDoc,
    mistakeJudgments: mistakeJudgmentsHook.judgments,
    exerciseSessions,
    tags,
    sources,
    isInitialized: problemsState.isInitialized,
    onMergeCloudData: async (mergedPayload, options) => {
      // 受信マージの適用前に現在状態を自動バックアップ。
      // 手動受信は保存できなければ適用せず false を返して受信自体を中止
      // させる。自動受信は保存失敗でも適用を続ける（capture 側で分岐）。
      const snapshotOk = await capturePreOperationSnapshot('Gist受信前', {
        auto: options?.auto,
      });
      if (!snapshotOk) return false;
      // 適用直前に現在の端末状態と再合体する（v290）。合体結果が作られて
      // からここまでの待ち時間に入った編集（お気に入り・印・削除など）を
      // 全置き換えで巻き戻さないため。再合体で混ざった未送信分は
      // クラウド署名と食い違うので「未同期あり」として正しく残る。
      const currentLocal = latestLocalPayloadRef.current;
      const payload = currentLocal
        ? mergeGistPayloadIntoLocal(currentLocal, mergedPayload)
        : mergedPayload;
      // 実際に画面へ適用する内容（再合体＋墓標絞り込み）。送信・署名・統計の
      // 基準として呼び出し側へ返す（v407、監査指摘4）。
      const appliedPayload = Array.isArray(payload.problems)
        ? {
            ...payload,
            problems: filterProblemsByTombstoneEntries(
              payload.problems,
              mergedPayload.deletedProblemIds
            ),
          }
        : payload;
      if (Array.isArray(payload.problems)) {
        // 受信合体の適用では開いている問題を保持する（v300）。自動受信が
        // 解説を読んでいる最中に走っても、先頭の問題へ切り替わらない。
        // 1回目の合体で削除が勝った問題は、再合体で戻っても画面に出さない（v405）。
        handleImportOverwrite(
          appliedPayload.problems,
          payload.tags && payload.tags.length > 0 ? payload.tags : tags,
          payload.crossNotes || [],
          payload.folders || [],
          { preserveActiveProblem: true }
        );
      }
      if (Array.isArray(payload.triggerCards)) {
        handleImportOverwriteTriggerCards(payload.triggerCards);
      }
      if (Array.isArray(payload.solutionThemes)) {
        handleImportOverwriteSolutionThemes(payload.solutionThemes);
      }
      if (Array.isArray(payload.subconsciousMemos)) {
        // 空も正しい状態として適用する（全削除が復活しない。v290）
        subconsciousMemosHook.importOverwriteMemos(payload.subconsciousMemos);
      }
      if (Array.isArray(payload.sources) && payload.sources.length > 0) {
        handleUpdateSources(payload.sources);
      }
      if (Array.isArray(payload.tags) && payload.tags.length > 0) {
        handleUpdateTags(payload.tags);
      }
      if (Array.isArray(payload.correctionRecords)) {
        setCorrectionRecords((prev) => mergeCorrectionRecords(prev, payload.correctionRecords || []));
      }
      if (payload.aiPromptData) {
        saveStoredAiPromptData(payload.aiPromptData);
      }
      if (Array.isArray(payload.tabOrder) && (payload.tabOrderUpdatedAt || '') >= tabOrderUpdatedAtRef.current) {
        const nextOrder = sanitizeTabOrder(payload.tabOrder);
        const nextAt = payload.tabOrderUpdatedAt || '';
        setTabOrder(nextOrder);
        setTabOrderUpdatedAt(nextAt);
        saveTabOrder(nextOrder, nextAt);
      }
      if (Array.isArray(payload.hiddenTabs) && (payload.tabOrderUpdatedAt || '') >= tabOrderUpdatedAtRef.current) {
        const nextHidden = sanitizeHiddenTabs(payload.hiddenTabs);
        setHiddenTabs(nextHidden);
        saveHiddenTabs(nextHidden);
      }
      if (Array.isArray(payload.bottomBarTabs) && (payload.tabOrderUpdatedAt || '') >= tabOrderUpdatedAtRef.current) {
        const nextBarTabs = sanitizeBottomBarTabs(payload.bottomBarTabs);
        setBottomBarTabs(nextBarTabs);
        saveBottomBarTabs(nextBarTabs);
      }
      if (typeof payload.reviewNewLimit === 'number' && (payload.tabOrderUpdatedAt || '') >= tabOrderUpdatedAtRef.current) {
        const nextLimit = sanitizeReviewNewLimit(payload.reviewNewLimit);
        setReviewNewLimit(nextLimit);
        saveReviewNewLimit(nextLimit);
      }
      if (Array.isArray(payload.stuckEvents)) {
        // マージ済み（イベントIDの和集合）の履歴で置き換える
        stuckEventsHook.replaceEvents(payload.stuckEvents);
      }
      if (Array.isArray(payload.mistakeRecords)) {
        // マージ済み（記録IDの和集合・墓標除外）の実戦ミス記録で置き換える
        mistakeRecordsHook.replaceRecords(payload.mistakeRecords);
      }
      if (Array.isArray(payload.selectedMistakes)) {
        // マージ済み（記録IDの和集合・墓標除外）の選択式ミス記録で置き換える
        selectedMistakesHook.replaceRecords(payload.selectedMistakes);
      }
      if (Array.isArray(payload.sideMemos)) {
        // マージ済み（記録IDの和集合・墓標除外）の付箋メモで置き換える（v211〜）
        sideMemosHook.replaceRecords(payload.sideMemos);
      }
      if (payload.mistakePatterns !== undefined) {
        // マージ済み（importedAt が新しい方）の判定用パターンで置き換える
        mistakePatternsHook.replaceDoc(payload.mistakePatterns ?? null);
      }
      if (payload.musePatrol !== undefined) {
        // マージ済み（エントリ・短評は和集合＋墓標、パターンは新しい方）の巡回ドキュメントで置き換える
        musePatrolHook.replaceDoc(payload.musePatrol ?? null);
      }
      if (payload.stuckMemos !== undefined) {
        // マージ済み（記録IDの和集合＋墓標）の詰まりどころメモで置き換える
        stuckMemosHook.replaceDoc(payload.stuckMemos ?? null);
      }
      if (payload.ownReview !== undefined) {
        // マージ済み（記録IDの和集合＋墓標）の自分の復習リストで置き換える
        ownReviewHook.replaceDoc(payload.ownReview ?? null);
      }
      if (payload.exerciseReservations !== undefined) {
        // マージ済み（記録IDの和集合＋墓標）の演習の予約ボックスで置き換える
        reservationsHook.replaceDoc(payload.exerciseReservations ?? null);
      }
      if (payload.agentInbox !== undefined) {
        // マージ済み（提案IDの和集合、審査が進んだ方が勝つ）の提案受け口で置き換える（v368〜）
        agentInboxHook.replaceInboxDoc(payload.agentInbox ?? null);
      }
      if (payload.agentTasks !== undefined) {
        // マージ済み（タスクIDの和集合、完了が基本勝つ）のタスク箱で置き換える（v368〜）
        agentInboxHook.replaceTasksDoc(payload.agentTasks ?? null);
      }
      if (Array.isArray(payload.mistakeJudgments)) {
        // マージ済み（問題IDごとに新しい方）の「ミスりそう」判定で置き換える
        mistakeJudgmentsHook.replaceJudgments(payload.mistakeJudgments);
      }
      if (payload.exerciseSessions) {
        // マージ済み（セクションごとに updatedAt が新しい方）の演習途中状態。
        // ローカルより新しいセクションだけ localStorage へ書き戻し、タブへ再読込を通知する。
        const mergedDoc = payload.exerciseSessions;
        const localDoc = exerciseDocRef.current;
        const newerKinds: Array<'memo' | 'examSet' | 'single'> = [];
        if (
          mergedDoc.memo &&
          (!localDoc.memo || Date.parse(mergedDoc.memo.updatedAt) > Date.parse(localDoc.memo.updatedAt))
        ) {
          newerKinds.push('memo');
        }
        if (
          mergedDoc.examSet &&
          (!localDoc.examSet || Date.parse(mergedDoc.examSet.updatedAt) > Date.parse(localDoc.examSet.updatedAt))
        ) {
          newerKinds.push('examSet');
        }
        if (
          mergedDoc.single &&
          (!localDoc.single || Date.parse(mergedDoc.single.updatedAt) > Date.parse(localDoc.single.updatedAt))
        ) {
          newerKinds.push('single');
        }
        exerciseDocRef.current = mergedDoc;
        setExerciseSessions(mergedDoc);
        saveStoredExerciseSyncDoc(mergedDoc);
        if (applyExerciseSectionsToLocal(mergedDoc, newerKinds)) {
          window.dispatchEvent(new Event(EXERCISE_REMOTE_APPLIED_EVENT));
        }
      }
      return appliedPayload;
    },
    onNotify: (msg, type) => {
      if (type === 'error') {
        setApiError(msg);
      }
    },
  });
  gistSyncRef.current = gistSync;

  // 演習のローカル保存（セッション／タイマー）を検知して同期ドキュメントを組み直す。
  // 中身が変わっていない保存（タブのマウント時の保存し直し等）では updatedAt を進めない。
  useEffect(() => {
    return subscribeExerciseLocalChange((section) => {
      const cur = exerciseDocRef.current;
      const now = new Date().toISOString();
      const next: ExerciseSyncDoc = {
        version: 1,
        memo: cur.memo,
        examSet: cur.examSet,
        single: cur.single,
      };
      if (section === 'memo') {
        const built = buildMemoSectionFromLocal(now);
        if (exerciseSectionContentKey(built, 'memo') === exerciseSectionContentKey(cur.memo, 'memo')) return;
        next.memo = built;
      } else if (section === 'examSet') {
        const built = buildExamSetSectionFromLocal(now);
        if (exerciseSectionContentKey(built, 'examSet') === exerciseSectionContentKey(cur.examSet, 'examSet')) return;
        next.examSet = built;
      } else {
        const built = buildSingleSectionFromLocal(now);
        if (exerciseSectionContentKey(built, 'single') === exerciseSectionContentKey(cur.single, 'single')) return;
        next.single = built;
      }
      exerciseDocRef.current = next;
      setExerciseSessions(next);
      saveStoredExerciseSyncDoc(next);
      gistSyncRef.current?.triggerDebouncedAutoSync();
    });
  }, []);

  // 元の場所へ戻る（v362）: 別の問題へ飛んだ時、飛ぶ前の場所
  // （タブ・問題・スクロール位置）を1つだけ覚え、浮きボタンで戻れる。
  // 戻ると今の場所が戻る先に入れ替わるので往復できる。
  const [returnPlace, setReturnPlace] = useState<ReturnPlace | null>(null);
  // 紐づいたノート・解法の折りたたみ（v362）: 経験則ノートと解法
  // インデックスの2枚を1つにまとめ、最初は1行、開くと切替で選ぶ。
  const [linkedFoldOpen, setLinkedFoldOpen] = useState(false);
  const [linkedSide, setLinkedSide] = useState<'notes' | 'dict'>('notes');
  useEffect(() => {
    setLinkedFoldOpen(false);
  }, [activeProblemId]);
  const lastPlaceRef = useRef<ReturnPlace | null>(null);
  const currentPlaceRef = useRef<{ tab: string; problemId: string | null }>({
    tab: activeTab,
    problemId: activeProblemId,
  });
  const suppressAutoScrollRef = useRef(false);
  useEffect(() => {
    currentPlaceRef.current = { tab: activeTab, problemId: activeProblemId };
    const next: ReturnPlace = {
      tab: activeTab,
      problemId: activeProblemId,
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
    };
    const decided = decideReturnPlace(lastPlaceRef.current, next);
    if (decided) setReturnPlace(decided);
    lastPlaceRef.current = next;
  }, [activeTab, activeProblemId]);
  useEffect(() => {
    const onScroll = () => {
      const last = lastPlaceRef.current;
      const cur = currentPlaceRef.current;
      if (last && last.tab === cur.tab && last.problemId === cur.problemId) {
        last.scrollY = window.scrollY;
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const handleReturnToPlace = useCallback(() => {
    if (!returnPlace) return;
    const target = returnPlace;
    setReturnPlace({
      tab: activeTab,
      problemId: activeProblemId,
      scrollY: window.scrollY,
    });
    suppressAutoScrollRef.current = true;
    if (target.problemId && target.problemId !== activeProblemId) {
      setActiveProblemId(target.problemId);
    }
    setActiveTab(target.tab as AppTab);
    // 描画が落ち着くまで数回、元の位置へ寄せる
    [80, 220, 450, 800].forEach((ms) => {
      setTimeout(() => {
        try {
          window.scrollTo({ top: target.scrollY, behavior: 'instant' as ScrollBehavior });
        } catch {
          window.scrollTo(0, target.scrollY);
        }
      }, ms);
    });
  }, [returnPlace, activeTab, activeProblemId, setActiveProblemId]);

  // Auto-scroll to problem section whenever active problem changes
  useEffect(() => {
    if (prevActiveProblemIdRef.current === null) {
      if (activeProblemId) {
        prevActiveProblemIdRef.current = activeProblemId;
      }
      return;
    }

    if (activeProblemId && activeProblemId !== prevActiveProblemIdRef.current) {
      prevActiveProblemIdRef.current = activeProblemId;
      if (suppressAutoScrollRef.current) {
        // 元の場所へ戻る時は先頭へ寄せず、位置の復元に任せる（v362）
        suppressAutoScrollRef.current = false;
      } else {
        scrollToProblem();
      }
    }
  }, [activeProblemId]);

  const handleSelectProblem = useCallback((id: string | null) => {
    const diagId = diagStart('select_problem', { id });
    setActiveProblemId(id);
    setIsSidebarOpen(false);
    setIsEditingProblem(false);
    scrollToProblem();
    diagEnd(diagId, { id });
  }, [setActiveProblemId, scrollToProblem]);

  // 問題リスト・カードへ渡す関数は固定化する。その場で作る関数を渡すと
  // 画面の再描画のたびに関数の同一性が変わり、ProblemCardItem の
  // メモ化（areProblemCardPropsEqual の cb チェック）が毎回落ちて、
  // 表示中の全カードが描き直しになる（診断モニターの cb.onSelect /
  // cb.onAddToReview 不一致が証拠）。
  const handleAddToReviewManual = useCallback(
    (id: string) => handleWriteStuckMemoById(id, 'manual'),
    [handleWriteStuckMemoById]
  );
  const handleOpenProblemFromCatalog = useCallback(
    (id: string) => {
      catalogAnchorProblemIdRef.current = id;
      setActiveProblemId(id);
      setActiveTab('problems');
      scrollToProblem();
    },
    [scrollToProblem]
  );
  const handleSelectProblemFromPicker = useCallback(
    (id: string) => {
      handleSelectProblem(id);
      setIsProblemSearchOpen(false);
    },
    [handleSelectProblem]
  );
  const handleStartQuizFromPicker = useCallback(
    (p: MathProblem) => {
      setIsProblemSearchOpen(false);
      handleStartQuiz(p);
    },
    [handleStartQuiz]
  );

  // 問題解説の前/次ナビ: 並びは問題リストの標準（新しい順）に合わせる
  const detailNav = useMemo(() => {
    const sorted = [...problems].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const idx = activeProblem ? sorted.findIndex((p) => p.id === activeProblem.id) : -1;
    return {
      total: sorted.length,
      index: idx,
      prevId: idx > 0 ? sorted[idx - 1].id : null,
      nextId: idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1].id : null,
    };
  }, [problems, activeProblem]);

  const onSaveProblemEditAndClose = (data: {
    title: string;
    university: string;
    field: string;
    problemText: string;
    folderId?: string | null;
    folderIds?: string[];
    subjectPayload?: import('./types').SubjectPayload;
  }) => {
    handleSaveProblemEdit(data);
    setIsEditingProblem(false);
  };


  // Full loading splash guard until IndexedDB data is completely loaded
  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-6 text-slate-700">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-200 animate-pulse">
            <Sparkles className="w-6 h-6 animate-spin" />
          </div>
          <div className="text-center space-y-1">
            <h3 className="font-extrabold text-base text-slate-800">問題データを読み込み中...</h3>
            <p className="text-xs text-slate-500">大容量ストレージから安全に復元しています</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <NextActionDecisionContext.Provider value={nextActionDecisions}>
    <ErrorBoundary>
      <SaveFailureToast />
      <UpdateBanner />
      <ConfirmDialogHost />
      <div ref={mainScrollRef} className="min-h-screen bg-[#f8fafc] text-slate-800 font-sans flex flex-col antialiased" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        {isStagingHostname(window.location.hostname) && (
          <div className="bg-red-600 text-white text-center text-sm font-extrabold py-2 px-3">
            試用環境（本番ではありません・データは写しです）
          </div>
        )}
        

        {/* Tab: ホーム（開いた時に表示される入口。今日の分＋目次） */}
        <div className={activeTab === 'home' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.home && (
            <InactiveTabFreeze isActive={activeTab === 'home'}>
              {() => (
                <HomeTab
                  recommendationCount={recommendationCount}
                  smallUnitReviewCount={smallUnitReviewCount}
                  problemCount={problems.length}
                  subjectCounts={problems.reduce((acc, problem) => {
                    const subject = problem.subjectPayload?.subject ?? subjectFromFields(parseProblemFields(problem.field));
                    if (subject) acc[subject] += 1;
                    return acc;
                  }, { '化学': 0, '生物': 0, '物理': 0, '地学': 0 } as Record<'化学'|'生物'|'物理'|'地学', number>)}
                  onOpenSubject={(subject) => {
                    setCatalogFieldFilter({ field: subject, nonce: Date.now() });
                    handleTabChange('materials');
                  }}
                  myRulesCount={crossNotes.filter((n) => n.isPinned).length}
                  crossNotesCount={crossNotes.filter((n) => !n.isPinned).length}
                  vaultCount={correctionRecords.filter((r) => r.kind === 'memo-exercise').length}
                  examVaultCount={correctionRecords.filter((r) => r.kind === 'exam-set').length}
                  singleVaultCount={correctionRecords.filter((r) => r.kind === 'single').length}
                  hiddenTabs={hiddenTabs}
                  onNavigate={(tab) => {
                    // 演習（本番セット／メモ演習／単問）への入口はホーム前面から消した。
                    // 画面とデータは残し、ノート奥で二重に畳んだ旧形式からだけ開く。
                    if (tab === 'examVault') { setVisitedVaultExam(true); setVaultMode('exam'); handleTabChange('vault'); }
                    else if (tab === 'singleVault') { setVisitedVaultSingle(true); setVaultMode('single'); handleTabChange('vault'); }
                    else if (tab === 'vault') { setVisitedVaultSingle(true); setVaultMode('single'); handleTabChange('vault'); }
                    else handleTabChange(tab);
                  }}
                  onOpenDataManagement={() => setIsDataManagementOpen(true)}
                  onOpenProblemIntake={() => setIsProblemIntakeOpen(true)}
                  onOpenExplanationImport={() => {
                    setMarkdownImportInitialMode('update');
                    setIsMarkdownImportOpen(true);
                  }}
                  onOpenHokudaiImport={() => setHokudaiImportOpen(true)}
                  intakeWaitingCount={intakeWaitingCount}
                  lastProblem={
                    lastOpenedProblem
                      ? {
                          id: lastOpenedProblem.id,
                          title: lastOpenedProblem.title,
                          university: lastOpenedProblem.university,
                        }
                      : null
                  }
                  onOpenLastProblem={handleOpenLastProblem}
                  onSearchCatalog={handleHomeCatalogSearch}
                  museInboxUnread={museInboxUnread}
                  showMuseNewArrivalCard={showMuseNewArrivalCard}
                  onMarkMuseNewArrivalSeen={musePatrolHook.markHomeNewArrivalSeen}
                  explanationAppliedSeenAt={musePatrolHook.doc?.inboxSeenAt?.explanations || ''}
                  onMarkExplanationAppliedSeen={() => musePatrolHook.markInboxSeen('explanations')}
                  explanationInboxItems={explanationInboxItems || []}
                  onApproveExplanationInbox={handleApproveExplanationInbox}
                  onOverwriteExplanationInbox={handleOverwriteExplanationInbox}
                  onOverwriteAllExplanationInbox={handleOverwriteAllExplanationInbox}
                  onRejectExplanationInbox={handleRejectExplanationInbox}
                  onOpenExplanationInboxProblem={handleOpenExplanationInboxProblem}
                  pendingProposalCount={countPendingProposalsNeedingJudgment(
                    musePatrolHook.doc?.noteProposals,
                    crossNotes
                  )}
                  onOpenNoteProposals={() => {
                    setProposalInboxOpenSignal((n) => n + 1);
                    handleTabChange('crossNotes');
                  }}
                  agentProposalCount={agentProposalWaitingCount}
                  onOpenAgentProposals={() => handleTabChange('candidates')}
                  agentTaskCount={agentTaskCount}
                  agentTaskBreakdown={agentTaskBreakdown}
                  sideMemoUnreadCount={sideMemoUnreadTotal}
                  patrolStatusText={patrolStatus.text}
                  patrolDone={patrolStatus.done}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab: 候補箱（巡回の提案。承認待ちはここで1行提案から決める） */}
        <div className={activeTab === 'candidates' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.candidates && (
            <div className="w-full px-3 sm:px-4 lg:px-6 py-4">
              <AgentProposalInbox
                embedded
                open
                proposals={agentInboxHook.inboxDoc?.proposals || []}
                onApprove={(id, rect) => void handleApproveAgentProposal(id, undefined, undefined, rect)}
                onOverwrite={(id) => void handleApproveAgentProposal(id, 'overwrite')}
                onApproveAsNew={(id) => void handleApproveAgentProposal(id, 'asNew')}
                onApproveMany={(ids) => void handleApproveAgentProposals(ids)}
                onReject={handleRejectAgentProposal}
                conflicts={syncConflicts}
                onRestoreConflict={(id) => void handleRestoreConflict(id)}
                onDiscardConflict={(id) => void handleDiscardConflict(id)}
                onClose={() => handleTabChange('today')}
                noteProposalCount={countPendingProposalsNeedingJudgment(
                  musePatrolHook.doc?.noteProposals,
                  crossNotes
                )}
                onOpenNoteProposals={() => {
                  setProposalInboxOpenSignal((n) => n + 1);
                  handleTabChange('crossNotes');
                }}
              />
            </div>
          )}
        </div>

        {/* Tab: Problem Catalog & Folders */}
        <div className={activeTab === 'catalog' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.catalog && (
            <InactiveTabFreeze isActive={activeTab === 'catalog'}>
              {() => (
                <ProblemCatalogTab
                  problems={problems}
                  folders={folders}
                  tags={tags}
                  onCreateFolder={handleCreateFolder}
                  onUpdateFolder={handleUpdateFolder}
                  onDeleteFolder={handleDeleteFolder}
                  onReorderFolders={handleReorderFolders}
                  onMoveProblemsToFolder={handleMoveProblemsToFolder}
                  onUpdateProblemsFolders={handleUpdateProblemsFolders}
                  onAddProblemsToFolders={handleAddProblemsToFolders}
                  onBatchDeleteProblems={handleBatchDeleteProblems}
                  onToggleWeak={handleToggleWeak}
                  onToggleFavorite={handleToggleFavorite}
                  onAddToReview={handleAddToReviewManual}
                  onNextAction={handleNextActionById}
                  onStartSingleExercise={handleStartSingleExerciseById}
                  nextActionRegisteredIds={nextActionRegisteredIds}
                  mistakeRiskLabels={mistakeRiskLabels}
                  recordProblemIds={catalogRecordProblemIds}
                  onSetMasteryStatus={handleSetMasteryStatus}
                  onCycleMasteryStatus={handleCycleMasteryStatus}
                  onDeleteProblem={handleDeleteProblem}
                  onOpenProblem={handleOpenProblemFromCatalog}
                  todayRecommendationCount={recommendationCount}
                  ownReviewCount={ownReviewHook.doc?.items.length ?? 0}
                  onOpenToday={() => handleTabChange('today')}
                  candidateWaitingCount={agentProposalWaitingCount}
                  onOpenCandidates={() => handleTabChange('candidates')}
                  onOpenVault={() => { setVisitedVaultSingle(true); setVaultMode('single'); handleTabChange('vault'); }}
                  onStartQuiz={handleStartQuiz}
                  onOpenRandomQuiz={handleOpenQuizConfig}
                  onStartMemoExerciseWithFilter={handleStartMemoExerciseWithFilter}
                  onCreateNewProblem={() => {
                    // 「設定なしで問題を入れる」は新規問題登録を開く（上へ戻るだけにしない）
                    setMarkdownImportInitialMode('new');
                    setIsMarkdownImportOpen(true);
                  }}
                  onOpenDataManagement={() => setIsDataManagementOpen(true)}
                  onOpenExternalAiImport={() => {
                    setMarkdownImportInitialMode('update');
                    setIsMarkdownImportOpen(true);
                  }}
                  onOpenProblemIntake={() => setIsProblemIntakeOpen(true)}
                  onOpenLightbox={(data, title) => {
                    setLightboxImage(data);
                    setLightboxTitle(title);
                  }}
                  onUpdateMemo={handleUpdateProblemMemo}
                  onUpdateTags={handleUpdateTags}
                  onOpenSourceManagement={() => setIsSourceManagementOpen(true)}
                  initialSearchTerm={catalogInitialSearch}
                  initialFieldFilter={catalogFieldFilter}
                  onClearInitialSearchTerm={handleClearCatalogInitialSearch}
                  returnAnchor={catalogReturnAnchor}
                  explanationInboxItems={explanationInboxItems || []}
                  onApproveExplanationInbox={handleApproveExplanationInbox}
                  onOverwriteExplanationInbox={handleOverwriteExplanationInbox}
                  onOverwriteAllExplanationInbox={handleOverwriteAllExplanationInbox}
                  onRejectExplanationInbox={handleRejectExplanationInbox}
                  onOpenExplanationInboxProblem={handleOpenExplanationInboxProblem}
                  explanationAppliedSeenAt={musePatrolHook.doc?.inboxSeenAt?.explanations || ''}
                  onMarkExplanationAppliedSeen={() => musePatrolHook.markInboxSeen('explanations')}
                  freeInsights={subconsciousMemosHook.memos}
                  onAddFreeInsight={(text) => subconsciousMemosHook.addMemo(text, '全般')}
                  onUpdateFreeInsight={(id, text) => subconsciousMemosHook.updateMemo(id, { text })}
                  onDeleteFreeInsight={subconsciousMemosHook.deleteMemo}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {pendingSop && !sopPasteOpen && (
          <div className="mb-3 rounded-xl bg-indigo-600 text-white px-4 py-3 flex flex-wrap items-center gap-3 shadow-md">
            <div className="text-xs sm:text-[13px] font-bold flex-1 min-w-[220px]">
              📋 SOP生成から戻ってきましたか？
              {pendingSop.theme && <span className="ml-1 bg-white/20 rounded px-1.5 py-0.5">テーマ: {pendingSop.theme}</span>}
              <span className="block sm:inline sm:ml-2 font-medium text-indigo-100">AIの出力を貼ると、そのまま経験則ノートになります。</span>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setSopPasteOpen(true)} className="px-3.5 py-2 bg-white text-indigo-700 rounded-lg text-xs font-extrabold cursor-pointer hover:bg-indigo-50 transition-colors shadow-sm">
                貼り付けてノート化
              </button>
              <button type="button" onClick={handleDismissPendingSop} className="px-3 py-2 bg-white/15 hover:bg-white/25 text-white rounded-lg text-xs font-extrabold cursor-pointer transition-colors">
                閉じる
              </button>
            </div>
          </div>
        )}
        {sopImportResult && (
          <div className="mb-3 rounded-xl bg-emerald-600 text-white px-4 py-3 flex flex-wrap items-center gap-3 shadow-md" data-testid="sop-import-result">
            <div className="text-xs sm:text-[13px] font-bold flex-1 min-w-[220px]">
              ✓ {sopImportResult}
            </div>
            <button type="button" onClick={() => setSopImportResult(null)} className="px-3 py-2 bg-white/15 hover:bg-white/25 text-white rounded-lg text-xs font-extrabold cursor-pointer transition-colors shrink-0">
              閉じる
            </button>
          </div>
        )}
        <SopPasteNoteModal
          isOpen={sopPasteOpen}
          theme={pendingSop?.theme || ''}
          onClose={() => setSopPasteOpen(false)}
          onCreate={handleCreateNoteFromSopPaste}
          onCreateMany={handleCreateManyNotesFromSopPaste}
          getOverwriteTargets={getSopOverwriteTargets}
        />


        {NOTE_HUB_TAB_IDS.includes(activeTab) && (
          <NotesHubSwitcher current={activeTab} onSelect={handleTabChange} />
        )}

        {/* Tab 1: Principles Dictionary */}
        <div className={activeTab === 'principles' ? 'flex-1 w-full p-3 sm:p-5 md:p-6' : 'hidden'}>
          {visitedTabs.principles && (
            <InactiveTabFreeze isActive={activeTab === 'principles'}>
              {() => (
                <PrinciplesDictionary
                  problems={problems}
                  folders={folders}
                  onOpenProblem={(problemId) => {
                    setActiveProblemId(problemId);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  tags={tags}
                  onOpenDataManagement={() => setIsDataManagementOpen(true)}
                  onOpenImageLightbox={(data, title) => {
                    setLightboxImage(data);
                    setLightboxTitle(title);
                  }}
                  onUpdateProblemMemo={handleUpdateProblemMemo}
                  onCycleMasteryStatus={handleCycleMasteryStatus}
                  ownReviewProblemIds={ownReviewProblemIds}
                  onRequestAddOwnReview={handleAddToOwnReview}
                  nextActionRegisteredIds={nextActionRegisteredIds}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab: My Rules （経験則ノートのピン留め集） */}
        <div className={activeTab === 'myRules' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.myRules && (
            <InactiveTabFreeze isActive={activeTab === 'myRules'}>
              {() => (
                <MyRulesTab
                  notes={crossNotes}
                  problems={problems}
                  folders={folders}
                  tags={tags}
                  onSaveNote={handleSaveCrossNote}
                  onNextAction={handleNextActionById}
                  onGoToNotes={() => handleTabChange('crossNotes')}
                  noteProposals={musePatrolHook.doc?.noteProposals ?? []}
                  onApplyProposalNotes={handleApplyProposalNotes}
                  onSetNoteProposalStatus={musePatrolHook.setNoteProposalStatus}
                  onBeforeBulkNoteProposalApply={() =>
                    capturePreOperationSnapshot('一括書換前')
                  }
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab 2: Cross Notes */}
        <div className={activeTab === 'crossNotes' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.crossNotes && (
            <InactiveTabFreeze isActive={activeTab === 'crossNotes'}>
              {() => (
                <CrossNoteTab
                  notes={crossNotes}
                  problems={problems}
                  folders={folders}
                  activeNoteId={activeCrossNoteId}
                  onSelectNote={(id) => setActiveCrossNoteId(id)}
                  onSaveNote={handleSaveCrossNote}
                  onDeleteNote={handleDeleteCrossNote}
                  onMoveNoteToFreeInsight={(note) => {
                    const text = composeInsightTextFromNote(note);
                    if (!text) return;
                    const linkedIds = note.relatedProblemIds || [];
                    if (linkedIds.length > 0) {
                      // リンク済みの問題がある場合は、その問題の気づきメモへ統合する
                      linkedIds.forEach((pid) => {
                        const prob = problems.find((pr) => pr.id === pid);
                        if (!prob) return;
                        const existing = (prob.insightMemo || '').trim();
                        if (existing.includes(text)) return;
                        handleUpdateActiveProblemExplanation(
                          {
                            insightMemo: existing ? `${existing}\n\n${text}` : text,
                            memoUpdatedAt: new Date().toISOString(),
                          },
                          pid
                        );
                      });
                    } else {
                      const category = (note.categories && note.categories[0]) || '全般';
                      subconsciousMemosHook.addMemo(text, category);
                    }
                    handleDeleteCrossNote(note.id);
                  }}
                  onCreateNewNote={handleCreateNewCrossNote}
                  onOpenSopPaste={() => setSopPasteOpen(true)}
                  onOpenProblem={(problemId) => {
                    setActiveProblemId(problemId);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  onNextAction={handleNextActionById}
                  nextActionRegisteredIds={nextActionRegisteredIds}
                  onGoToMyRules={() => handleTabChange('myRules')}
                  onOpenLightbox={(data, title) => {
                    setLightboxImage(data);
                    setLightboxTitle(title);
                  }}
                  tags={tags}
                  onAddCardToNote={handleAddCardToCrossNote}
                  onUpdateCardInNote={handleUpdateCardInCrossNote}
                  onDeleteCardFromNote={handleDeleteCardFromCrossNote}
                  onAddCrossNoteExchange={handleAddCrossNoteExchange}
                  onDeleteCrossNoteMessage={handleDeleteCrossNoteMessage}
                  onEditCrossNoteMessage={handleEditCrossNoteMessage}
                  onClearCrossNoteHistory={handleClearCrossNoteHistory}
                  onMigrateToSolutionDict={handleMigrateCrossNoteToSolutionDict}
                  noteProposals={musePatrolHook.doc?.noteProposals ?? []}
                  proposalInboxOpenSignal={proposalInboxOpenSignal}
                  onApplyProposalNotes={handleApplyProposalNotes}
                  onSaveNotesBatch={handleSaveCrossNotesBatch}
                  onSetNoteProposalStatus={musePatrolHook.setNoteProposalStatus}
                  onBeforeBulkNoteProposalApply={() =>
                    capturePreOperationSnapshot('一括書換前')
                  }
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab 3: Trigger Cards */}
        <div className={activeTab === 'triggerCards' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.triggerCards && (
            <InactiveTabFreeze isActive={activeTab === 'triggerCards'}>
              {() => (
                <TriggerCardTab
                  cards={triggerCards}
                  tags={tags}
                  onAddCard={handleAddTriggerCard}
                  onUpdateCard={handleUpdateTriggerCard}
                  onDeleteCard={handleDeleteTriggerCard}
                  onToggleMastered={handleToggleTriggerMastered}
                  onResetToInitial={async () => {
                    // 定石カードの初期化も破壊的操作なので、適用前にスナップショットを取る
                    const ok = await capturePreOperationSnapshot('初期化前');
                    if (!ok) return;
                    handleResetTriggerCards();
                  }}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab 4: Solution Dictionary (典型解法インデックス辞典) */}
        <div className={activeTab === 'solutionDict' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.solutionDict && (
            <InactiveTabFreeze isActive={activeTab === 'solutionDict'}>
              {() => (
                <SolutionDictionaryTab
                  themes={solutionThemes}
                  problems={problems}
                  folders={folders}
                  activeThemeId={activeSolutionThemeId}
                  onSelectTheme={(id) => setActiveSolutionThemeId(id)}
                  onSaveTheme={handleSaveSolutionTheme}
                  onDeleteTheme={handleDeleteSolutionTheme}
                  onCreateNewTheme={handleCreateNewSolutionTheme}
                  onOpenProblem={(problemId) => {
                    setActiveProblemId(problemId);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  onOpenLightbox={(data, title) => {
                    setLightboxImage(data);
                    setLightboxTitle(title);
                  }}
                  tags={tags}
                  onAddThemeExchange={handleAddSolutionThemeExchange}
                  onDeleteThemeMessage={handleDeleteSolutionThemeMessage}
                  onEditThemeMessage={handleEditSolutionThemeMessage}
                  onClearThemeHistory={handleClearSolutionThemeHistory}
                  onMigrateToCrossNote={handleMigrateSolutionDictToCrossNote}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab 5: Subconscious Memo (刷り込みメモ帳) */}
        <div className={activeTab === 'subconsciousMemo' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.subconsciousMemo && (
            <InactiveTabFreeze isActive={activeTab === 'subconsciousMemo'}>
              {() => (
                <SubconsciousMemoTab hook={subconsciousMemosHook} />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab: 今日のおすすめ問題（巡回のおすすめ中心。小さい単位の仕分けは補助） */}
        <div className={activeTab === 'review' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.review && (
            <InactiveTabFreeze isActive={activeTab === 'review'}>
              {() => (
                <Suspense fallback={<TabLoadingFallback />}>
                  <ReviewTab
                    problems={problems}
                    viewSignal={reviewViewSignal}
                    onUpdateProblemSmallUnits={handleUpdateProblemSmallUnits}
                    onChangeFigureAnnotations={handleUpdateProblemFigureAnnotations}
                    onOpenProblemIntake={() => setIsProblemIntakeOpen(true)}
                    onOpenHokudaiImport={() => setHokudaiImportOpen(true)}
                    onOpenProblemList={() => handleTabChange('materials')}
                    onProposeAxisTrapUnits={handleProposeAxisTrapUnits}
                    onProposeMissedPieceUnits={handleProposeMissedPieceUnits}
                    recommendations={musePatrolHook.doc?.recommendations ?? []}
                    recommendationsUpdatedAt={musePatrolHook.doc?.recommendationsUpdatedAt ?? null}
                    topicRecommendations={musePatrolHook.doc?.topicRecommendations ?? []}
                    topicRecommendationsUpdatedAt={musePatrolHook.doc?.topicRecommendationsUpdatedAt ?? null}
                    topicHistory={musePatrolHook.doc?.topicHistory ?? []}
                    topicNamesWithNotes={
                      new Set(
                        [
                          ...(musePatrolHook.doc?.topicRecommendations ?? []),
                          ...(musePatrolHook.doc?.topicHistory ?? []).flatMap((h) => h.topics),
                        ]
                          .map((t) => t.name)
                          .filter((name) => {
                            const norm = (s: string) => s.replace(/\s+/g, '');
                            const q = norm(name);
                            return crossNotes.some((n) => {
                              const title = norm(n.title);
                              return title === q || title.includes(q) || q.includes(title);
                            });
                          })
                      )
                    }
                    onOpenTopicNote={(name) => {
                      const norm = (s: string) => s.replace(/\s+/g, '');
                      const q = norm(name);
                      const target = crossNotes.find((n) => {
                        const title = norm(n.title);
                        return title === q || title.includes(q) || q.includes(title);
                      });
                      if (target) {
                        setActiveCrossNoteId(target.id);
                        setActiveTab('crossNotes');
                      }
                    }}
                    records={correctionRecords}
                    stuckMemos={stuckMemosHook.doc?.memos ?? []}
                    onWriteStuckMemo={handleWriteStuckMemo}
                    onDeleteStuckMemo={stuckMemosHook.deleteMemo}
                    onUpdateStuckMemoText={stuckMemosHook.updateMemoText}
                    mistakeRecords={mistakeRecordsHook.records}
                    onAddMistakeRecords={mistakeRecordsHook.addRecords}
                    onDeleteMistakeRecord={mistakeRecordsHook.removeRecord}
                    selectedMistakes={selectedMistakesHook.records}
                    onDeleteSelectedMistake={selectedMistakesHook.removeRecord}
                    onUpdateSelectedMistakeComment={selectedMistakesHook.updateComment}
                    onUpdateSelectedMistakeQuote={selectedMistakesHook.updateQuote}
                    mistakePatternDoc={mistakePatternsHook.doc}
                    onImportMistakeFeedback={mistakePatternsHook.importFeedback}
                    onImportMistakeAnalysisOnly={mistakePatternsHook.importAnalysisOnly}
                    onDeleteMistakePattern={mistakePatternsHook.deletePattern}
                    mistakeJudgments={mistakeJudgmentsHook.judgments}
                    onSaveMistakeJudgment={mistakeJudgmentsHook.upsertJudgment}
                    ownReviewItems={ownReviewHook.doc?.items ?? []}
                    onUpdateOwnReviewReason={ownReviewHook.updateReason}
                    onReopenOwnReviewItem={ownReviewHook.reopenItem}
                    onRequestAddOwnReview={handleAddToOwnReview}
                    onRequestNextAction={handleAddToOwnReview}
                    memoReservationProblemIds={memoReservationProblemIds}
                    examReservationProblemIds={examReservationProblemIds}
                    singleReservationProblemIds={singleReservationProblemIds}
                    onAddOwnReviewDirect={(problem, reason) => ownReviewHook.addItem(problem.id, reason)}
                    onOpenExplanationAnchor={handleOpenExplanationAnchor}
                    ownReviewProblemIds={ownReviewProblemIds}
                    museProblemNotesByProblem={museProblemNotesByProblem}
                    museRepliesByTargetId={museRepliesByTargetId}
                    onAddMuseReply={musePatrolHook.addReply}
                    onDeleteMuseReply={musePatrolHook.deleteReply}
                    onOpenProblem={(problemId) => {
                      setActiveProblemId(problemId);
                      setActiveTab('problems');
                      scrollToProblem();
                    }}
                  />
                </Suspense>
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab: Meta Solution Rules (抽象化メタ解法ルール集) */}
        <div className={activeTab === 'metaRules' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.metaRules && (
            <InactiveTabFreeze isActive={activeTab === 'metaRules'}>
              {() => (
                <MetaSolutionRulesTab
                  key={metaActivationCount}
                  isActive={activeTab === 'metaRules'}
                  problems={problems}
                  folders={folders}
                  tags={tags}
                  onSelectProblem={(problemId) => {
                    const top = window.scrollY || document.documentElement.scrollTop || 0;
                    if (top > 0) {
                      sessionStorage.setItem('science_meta_scroll_pos', String(top));
                    }
                    sessionStorage.setItem('science_meta_last_problem_id', problemId);
                    setActiveProblemId(problemId);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  onSaveToCrossNotes={(problem) => {
                    const top = window.scrollY || document.documentElement.scrollTop || 0;
                    if (top > 0) {
                      sessionStorage.setItem('science_meta_scroll_pos', String(top));
                    }
                    sessionStorage.setItem('science_meta_last_problem_id', problem.id);
                    handleSaveIfThenFromProblem(problem);
                  }}
                  onAddToProblemMemo={(metaRuleText, problemId) => {
                    const top = window.scrollY || document.documentElement.scrollTop || 0;
                    if (top > 0) {
                      sessionStorage.setItem('science_meta_scroll_pos', String(top));
                    }
                    sessionStorage.setItem('science_meta_last_problem_id', problemId);
                    handleAddQuoteToProblemMemo(metaRuleText, problemId);
                  }}
                  onSaveToSolutionDict={(problem) => {
                    const top = window.scrollY || document.documentElement.scrollTop || 0;
                    if (top > 0) {
                      sessionStorage.setItem('science_meta_scroll_pos', String(top));
                    }
                    sessionStorage.setItem('science_meta_last_problem_id', problem.id);
                    handleSaveIfThenToSolutionDict(problem);
                  }}
                  onOpenCrossNotes={() => {
                    const top = window.scrollY || document.documentElement.scrollTop || 0;
                    if (top > 0) {
                      sessionStorage.setItem('science_meta_scroll_pos', String(top));
                    }
                    setActiveTab('crossNotes');
                  }}
                  onOpenSolutionDict={() => {
                    const top = window.scrollY || document.documentElement.scrollTop || 0;
                    if (top > 0) {
                      sessionStorage.setItem('science_meta_scroll_pos', String(top));
                    }
                    setActiveTab('solutionDict');
                  }}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab: 演習（メモ演習／本番セットをモード切り替えで統合） */}
        <div className={activeTab === 'memoExercise' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.memoExercise && (
            <>
              <div className="px-3 sm:px-5 pt-3 sm:pt-4 shrink-0">
                <p className="mb-2 text-xs font-bold text-slate-600" data-testid="science-exercise-guide">
                  理科演習：化学・生物・物理・地学の問題を解き、図・条件・手順を確かめ、解説と比べてミスを残します。同期やAPIキーがなくても、紙で解いた記録から始められます。
                </p>
                <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-3xl sm:rounded-full bg-slate-200/80 p-1" role="tablist" aria-label="演習モード">
                  <button
                    id="exercise-mode-single-btn"
                    onClick={() => { setVisitedExerciseSingle(true); setExerciseMode('single'); }}
                    className={`relative px-4 min-h-[44px] rounded-full text-xs font-extrabold transition-all cursor-pointer ${exerciseMode === 'single' ? 'bg-violet-700 text-white shadow' : 'text-slate-500 hover:text-violet-700'}`}
                  >
                    1問演習
                    {exerciseMode !== 'single' && !!loadActiveSingleExerciseSession() && (
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-violet-600 border-2 border-white" aria-label="1問演習進行中" />
                    )}
                  </button>
                  <button
                    id="exercise-mode-exam-btn"
                    onClick={() => setExerciseMode('exam')}
                    className={`relative px-4 min-h-[44px] rounded-full text-xs font-extrabold transition-all cursor-pointer ${exerciseMode === 'exam' ? 'bg-rose-700 text-white shadow' : 'text-slate-500 hover:text-rose-700'}`}
                  >
                    本番セット（5問・120分）
                    {exerciseMode !== 'exam' && !!loadActiveExamSetSession()?.problemIds.length && (
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-600 border-2 border-white" aria-label="本番セット進行中" />
                    )}
                  </button>
                  <button
                    id="exercise-mode-memo-btn"
                    onClick={() => setExerciseMode('memo')}
                    className={`px-4 min-h-[44px] rounded-full text-xs font-extrabold transition-all cursor-pointer ${exerciseMode === 'memo' ? 'bg-white text-slate-800 shadow' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    設計図演習
                  </button>
                </div>
              </div>
              <div className={exerciseMode === 'memo' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
                <InactiveTabFreeze isActive={activeTab === 'memoExercise' && exerciseMode === 'memo'}>
                  {() => (
                    <MemoExerciseTab
                  problems={problems}
                  folders={folders}
                  tags={tags}
                  initialFilter={memoExerciseInitialFilter}
                  onClearInitialFilter={() => setMemoExerciseInitialFilter(null)}
                  onGoToProblems={() => handleTabChange('problems')}
                  onOpenProblem={(id) => {
                    setActiveProblemId(id);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  onToggleFavorite={handleToggleFavorite}
                  onSetMasteryStatus={handleSetMasteryStatus}
                  onCycleMasteryStatus={handleCycleMasteryStatus}
                  correctionRecords={correctionRecords}
                  onSaveCorrectionRecord={handleSaveCorrectionRecord}
                  onOpenCorrectionVault={handleOpenCorrectionVault}
                  onNextAction={handleNextActionById}
                  reservationItems={(reservationsHook.doc?.items ?? []).filter((it) => it.kind === 'memo')}
                  onConsumeReservation={(problemId) => reservationsHook.deleteByProblem(problemId, 'memo')}
                  onRemoveReservation={reservationsHook.deleteItem}
                  onSetReservationPriorities={(ids) => reservationsHook.setPriorities('memo', ids)}
                />
              )}
            </InactiveTabFreeze>
              </div>
              {visitedExerciseExam && (
                <div className={exerciseMode === 'exam' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
                  <InactiveTabFreeze isActive={activeTab === 'memoExercise' && exerciseMode === 'exam'}>
                    {() => (
                      <ExamSetTab
                  problems={problems}
                  folders={folders}
                  tags={tags}
                  onGoToProblems={() => handleTabChange('problems')}
                  onOpenProblem={(id) => {
                    setActiveProblemId(id);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  onToggleFavorite={handleToggleFavorite}
                  onSetMasteryStatus={handleSetMasteryStatus}
                  onCycleMasteryStatus={handleCycleMasteryStatus}
                  correctionRecords={correctionRecords}
                  onSaveCorrectionRecord={handleSaveCorrectionRecord}
                  onLoadCorrectionPhotos={handleLoadCorrectionPhotos}
                  onOpenExamVault={handleOpenExamVault}
                  onNextAction={handleNextActionById}
                  reservationItems={(reservationsHook.doc?.items ?? []).filter((it) => it.kind === 'exam')}
                  onConsumeReservation={(problemId) => reservationsHook.deleteByProblem(problemId, 'exam')}
                  onRemoveReservation={reservationsHook.deleteItem}
                  onSetReservationPriorities={(ids) => reservationsHook.setPriorities('exam', ids)}
                      />
                    )}
                  </InactiveTabFreeze>
                </div>
              )}
              {visitedExerciseSingle && (
                <div className={exerciseMode === 'single' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
                  <InactiveTabFreeze isActive={activeTab === 'memoExercise' && exerciseMode === 'single'}>
                    {() => (
                      <SingleExerciseTab
                        problems={problems}
                        folders={folders}
                        tags={tags}
                        correctionRecords={correctionRecords}
                        onSaveCorrectionRecord={handleSaveCorrectionRecord}
                        onLoadCorrectionPhotos={handleLoadCorrectionPhotos}
                        onGoToProblems={() => handleTabChange('problems')}
                        onOpenProblem={(id) => {
                          setActiveProblemId(id);
                          setActiveTab('problems');
                          scrollToProblem();
                        }}
                        onToggleFavorite={handleToggleFavorite}
                        onSetMasteryStatus={handleSetMasteryStatus}
                        onCycleMasteryStatus={handleCycleMasteryStatus}
                        onNextAction={handleNextActionById}
                        onWriteMistakeRecord={(id) => handleWriteStuckMemoById(id, 'manual')}
                        onOpenSingleVault={handleOpenSingleVault}
                        reservationItems={(reservationsHook.doc?.items ?? []).filter((it) => it.kind === 'single')}
                        onConsumeReservation={(problemId) => reservationsHook.deleteByProblem(problemId, 'single')}
                        onRemoveReservation={reservationsHook.deleteItem}
                        onSetReservationPriorities={(ids) => reservationsHook.setPriorities('single', ids)}
                        launch={singleExerciseLaunch}
                        onClearLaunch={() => setSingleExerciseLaunch(null)}
                        onRequestStartSingle={handleStartSingleExercise}
                      />
                    )}
                  </InactiveTabFreeze>
                </div>
              )}
            </>
          )}
        </div>

        {/* Tab: Museのミスノート（巡回 Muse の書き込み先） */}
        <div className={activeTab === 'museNote' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.museNote && (
            <InactiveTabFreeze isActive={activeTab === 'museNote'}>
              {() => (
                <MuseNoteTab
                  doc={musePatrolHook.doc}
                  records={correctionRecords}
                  problems={problems}
                  onAddEntry={musePatrolHook.addEntry}
                  onSetPatternsText={musePatrolHook.setPatternsText}
                  onSetInstructionsText={musePatrolHook.setInstructionsText}
                  repliesByTargetId={museRepliesByTargetId}
                  onAddRecordComment={musePatrolHook.addRecordComment}
                  onAddProblemNote={musePatrolHook.addProblemNote}
                  onDeleteProblemNote={musePatrolHook.deleteProblemNote}
                  onAddTalkMessage={musePatrolHook.addTalkMessage}
                  onDeleteTalkMessage={musePatrolHook.deleteTalkMessage}
                  onSetRecommendations={musePatrolHook.setRecommendations}
                  onOpenVaultPart={handleOpenVaultPart}
                  onOpenExplanationAnchor={handleOpenExplanationAnchor}
                  onRequestNextAction={handleNextActionById}
                  onOpenProblem={(id) => {
                    setActiveProblemId(id);
                    setActiveTab('problems');
                    scrollToProblem();
                  }}
                  museQuoteTarget={museQuoteTarget}
                  onAddReply={musePatrolHook.addReply}
                  onDeleteReply={musePatrolHook.deleteReply}
                  onDeleteEntry={musePatrolHook.deleteEntry}
                  onDeleteComment={musePatrolHook.deleteComment}
                  onMarkPatrolDone={musePatrolHook.markPatrolDone}
                  onPullFromCloud={gistSync.handlePullFromCloud}
                  onPushToCloud={gistSync.handlePushToCloud}
                  onToggleAutoSync={gistSync.handleToggleAutoSync}
                  autoSyncEnabled={gistSync.autoSyncEnabled}
                  syncStatus={gistSync.syncStatus}
                  mistakeProblemIds={museDashboardMistakeProblemIds}
                  stuckMemoProblemIds={museDashboardStuckProblemIds}
                  onAddIssueDraft={musePatrolHook.addIssueDraft}
                  onDeleteIssueDraft={musePatrolHook.deleteIssueDraft}
                  onAddPatrolHealthLog={musePatrolHook.addPatrolHealthLog}
                  onMarkInboxSeen={musePatrolHook.markInboxSeen}
                  onGoToCrossNotes={() => handleTabChange('crossNotes')}
                  onGoToReview={() => handleTabChange('review')}
                  onOpenSideMemoProblem={(id) => {
                    setActiveProblemId(id);
                    setActiveTab('problems');
                    setSideMemoFocusId(null);
                    setSideMemoOpen(true);
                    musePatrolHook.markInboxSeen('sideMemo');
                    scrollToProblem();
                  }}
                />
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Tab: 保管庫（1問／本番／設計図の記録をモード切り替えで統合。1問が前面） */}
        <div className={activeTab === 'vault' ? 'flex-1 w-full flex flex-col' : 'hidden'}>
          {visitedTabs.vault && (
            <>
              <div className="px-3 sm:px-5 pt-3 sm:pt-4 shrink-0">
                <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-3xl sm:rounded-full bg-slate-200/80 p-1" role="tablist" aria-label="保管庫モード">
                  <button
                    id="vault-mode-single-btn"
                    onClick={() => { setVisitedVaultSingle(true); setVaultMode('single'); }}
                    className={`px-4 min-h-[44px] rounded-full text-xs font-extrabold transition-all cursor-pointer ${vaultMode === 'single' ? 'bg-violet-700 text-white shadow' : 'text-slate-500 hover:text-violet-700'}`}
                  >
                    1問の記録（{correctionRecords.filter((r) => r.kind === 'single').length}件）
                  </button>
                  <button
                    id="vault-mode-exam-btn"
                    onClick={() => setVaultMode('exam')}
                    className={`px-4 min-h-[44px] rounded-full text-xs font-extrabold transition-all cursor-pointer ${vaultMode === 'exam' ? 'bg-rose-700 text-white shadow' : 'text-slate-500 hover:text-rose-700'}`}
                  >
                    本番セットの記録（{correctionRecords.filter((r) => r.kind === 'exam-set').length}件）
                  </button>
                  <button
                    id="vault-mode-memo-btn"
                    onClick={() => setVaultMode('memo')}
                    className={`px-4 min-h-[44px] rounded-full text-xs font-extrabold transition-all cursor-pointer ${vaultMode === 'memo' ? 'bg-white text-slate-800 shadow' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    設計図の記録（{correctionRecords.filter((r) => r.kind === 'memo-exercise').length}件）
                  </button>
                </div>
              </div>
              <div className={vaultMode === 'memo' ? '' : 'hidden'}>
                <InactiveTabFreeze isActive={activeTab === 'vault' && vaultMode === 'memo'}>
              {() => (
                <div className="w-full p-1.5 sm:p-5 md:p-6 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
                    <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50">
                      <div className="flex items-center gap-2">
                        <Archive className="w-4 h-4 text-teal-600" />
                        <h2 className="text-xs sm:text-sm font-extrabold text-slate-800">設計図の記録（添削履歴）</h2>
                        <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
                          {correctionRecords.filter((r) => r.kind === 'memo-exercise').length}件
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">添削の取り込みは理科演習の設計図演習から行います</span>
                    </div>
                    <div className="p-2 sm:p-4">
                      {correctionRecords.filter((r) => r.kind === 'memo-exercise').length === 0 ? (
                        <div className="space-y-2" data-testid="memo-vault-empty">
                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            まだ添削の保存がありません。設計図演習で添削を受けて取り込むと、ここに保管されます。
                          </p>
                          <button type="button" onClick={() => { setExerciseMode('memo'); handleTabChange('memoExercise'); }} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-teal-700 text-white text-xs font-black cursor-pointer active:scale-95">設計図演習へ</button>
                        </div>
                      ) : (
                        <CorrectionHistoryList
                          records={correctionRecords.filter((r) => r.kind === 'memo-exercise')}
                          problems={problems}
                          museCommentsByRecordId={museCommentsByRecordId}
                          museCommentsByRecordProblem={museCommentsByRecordProblem}
                          museRelatedCommentsByRecordProblem={museRelatedCommentsByRecordProblem}
                          museRepliesByTargetId={museRepliesByTargetId}
                          museQuoteTarget={museQuoteTarget}
                          onAddMuseReply={(commentId, body, quote) =>
                            musePatrolHook.addReply('comment', commentId, body, loadPatrolWriter(), quote)
                          }
                          onLoadPhotos={handleLoadCorrectionPhotosDetailed}
                          onNextAction={handleNextActionById}
                          onOpenProblem={(id) => {
                            setActiveProblemId(id);
                            setActiveTab('problems');
                            scrollToProblem();
                          }}
                          focusTarget={vaultFocus}
                          onJumpToVaultPart={handleOpenVaultPart}
                          quoteTarget={correctionQuoteTarget}
                          onReimport={(record) => setVaultReimportRecord(record)}
                          onDelete={handleDeleteCorrectionRecord}
                          onUpdateRecord={handleUpdateCorrectionRecord}
                          onDeletePhoto={handleDeleteCorrectionPhoto}
                          onOpenLinkedRecord={handleOpenLinkedCorrectionRecord}
                        />
                      )}
                    </div>
                  </div>

                  {/* Correction Re-import Modal (保管庫の履歴「取り込み直す」から開く) */}
                  {vaultReimportRecord && (
                    <CorrectionIntakeModal
                      isOpen={true}
                      problems={problems}
                      problemIds={vaultReimportRecord.problemIds}
                      reimportRecord={vaultReimportRecord}
                      onClose={() => setVaultReimportRecord(null)}
                      onSave={handleSaveCorrectionRecord}
                    />
                  )}
                </div>
              )}
                </InactiveTabFreeze>
              </div>
              {visitedVaultExam && (
                <div className={vaultMode === 'exam' ? '' : 'hidden'}>
                  <InactiveTabFreeze isActive={activeTab === 'vault' && vaultMode === 'exam'}>
              {() => (
                <div className="w-full p-1.5 sm:p-5 md:p-6 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
                    <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50">
                      <div className="flex items-center gap-2">
                        <Archive className="w-4 h-4 text-rose-700" />
                        <h2 className="text-xs sm:text-sm font-extrabold text-slate-800">本番セットの記録（採点履歴）</h2>
                        <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
                          {correctionRecords.filter((r) => r.kind === 'exam-set').length}件
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">設計図の評価・採点の取り込みは理科演習から行います</span>
                    </div>
                    <div className="p-2 sm:p-4">
                      {correctionRecords.filter((r) => r.kind === 'exam-set').length === 0 ? (
                        <div className="space-y-2" data-testid="exam-vault-empty">
                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            まだ本番セットの記録がありません。本番セットを解いて採点を取り込むと、ここに保管されます（設計図の記録とは別です）。
                          </p>
                          <button type="button" onClick={() => { setVisitedExerciseExam(true); setExerciseMode('exam'); handleTabChange('memoExercise'); }} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-rose-700 text-white text-xs font-black cursor-pointer active:scale-95">本番セットへ</button>
                        </div>
                      ) : (
                        <CorrectionHistoryList
                          records={correctionRecords.filter((r) => r.kind === 'exam-set')}
                          problems={problems}
                          museCommentsByRecordId={museCommentsByRecordId}
                          museCommentsByRecordProblem={museCommentsByRecordProblem}
                          museRelatedCommentsByRecordProblem={museRelatedCommentsByRecordProblem}
                          museRepliesByTargetId={museRepliesByTargetId}
                          museQuoteTarget={museQuoteTarget}
                          onAddMuseReply={(commentId, body, quote) =>
                            musePatrolHook.addReply('comment', commentId, body, loadPatrolWriter(), quote)
                          }
                          onLoadPhotos={handleLoadCorrectionPhotosDetailed}
                          onNextAction={handleNextActionById}
                          onOpenProblem={(id) => {
                            setActiveProblemId(id);
                            setActiveTab('problems');
                            scrollToProblem();
                          }}
                          focusTarget={examVaultFocus}
                          onJumpToVaultPart={handleOpenVaultPart}
                          quoteTarget={correctionQuoteTarget}
                          onReimport={(record) => setExamVaultReimportRecord(record)}
                          onDelete={handleDeleteCorrectionRecord}
                          onUpdateRecord={handleUpdateCorrectionRecord}
                          onDeletePhoto={handleDeleteCorrectionPhoto}
                          onOpenLinkedRecord={handleOpenLinkedCorrectionRecord}
                        />
                      )}
                    </div>
                  </div>

                  {/* Exam-set Re-import Modal (本番保管庫の履歴「取り込み直す」から開く) */}
                  {examVaultReimportRecord && (
                    <ExamSetIntakeModal
                      isOpen={true}
                      onClose={() => setExamVaultReimportRecord(null)}
                      intakeLabel="本番セットの記録の取り込み直し"
                      photoLabel="写真"
                      problemIds={examVaultReimportRecord.problemIds}
                      problems={problems}
                      existingRecord={examVaultReimportRecord}
                      onSave={handleSaveCorrectionRecord}
                      onLoadExistingPhotos={handleLoadCorrectionPhotos}
                    />
                  )}
                </div>
              )}
                  </InactiveTabFreeze>
                </div>
              )}
              {visitedVaultSingle && (
                <div className={vaultMode === 'single' ? '' : 'hidden'}>
                  <InactiveTabFreeze isActive={activeTab === 'vault' && vaultMode === 'single'}>
              {() => (
                <div className="w-full p-1.5 sm:p-5 md:p-6 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
                    <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50">
                      <div className="flex items-center gap-2">
                        <Archive className="w-4 h-4 text-violet-700" />
                        <h2 className="text-xs sm:text-sm font-extrabold text-slate-800">1問の記録（添削・採点履歴）</h2>
                        <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
                          {correctionRecords.filter((r) => r.kind === 'single').length}件
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">答案採点の取り込みは理科演習の1問演習から行います</span>
                    </div>
                    <div className="p-2 sm:p-4">
                      {correctionRecords.filter((r) => r.kind === 'single').length === 0 ? (
                        <div className="space-y-2" data-testid="single-vault-empty">
                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            まだ1問演習の記録がありません。1問解いて答案採点を取り込むと、ここに保管されます（設計図・本番セットの記録とは別です）。
                          </p>
                          <button type="button" onClick={() => { setVisitedExerciseSingle(true); setExerciseMode('single'); handleTabChange('memoExercise'); }} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-violet-700 text-white text-xs font-black cursor-pointer active:scale-95">1問演習へ</button>
                        </div>
                      ) : (
                        <CorrectionHistoryList
                          records={correctionRecords.filter((r) => r.kind === 'single')}
                          problems={problems}
                          museCommentsByRecordId={museCommentsByRecordId}
                          museCommentsByRecordProblem={museCommentsByRecordProblem}
                          museRelatedCommentsByRecordProblem={museRelatedCommentsByRecordProblem}
                          museRepliesByTargetId={museRepliesByTargetId}
                          museQuoteTarget={museQuoteTarget}
                          onAddMuseReply={(commentId, body, quote) =>
                            musePatrolHook.addReply('comment', commentId, body, loadPatrolWriter(), quote)
                          }
                          onLoadPhotos={handleLoadCorrectionPhotosDetailed}
                          onNextAction={handleNextActionById}
                          onOpenProblem={(id) => {
                            setActiveProblemId(id);
                            setActiveTab('problems');
                            scrollToProblem();
                          }}
                          focusTarget={singleVaultFocus}
                          onJumpToVaultPart={handleOpenVaultPart}
                          quoteTarget={correctionQuoteTarget}
                          onReimport={(record) => setSingleVaultReimportRecord(record)}
                          onDelete={handleDeleteCorrectionRecord}
                          onUpdateRecord={handleUpdateCorrectionRecord}
                          onDeletePhoto={handleDeleteCorrectionPhoto}
                          onOpenLinkedRecord={handleOpenLinkedCorrectionRecord}
                        />
                      )}
                    </div>
                  </div>

                  {singleVaultReimportRecord && (
                    <ExamSetIntakeModal
                      isOpen={true}
                      variant="single"
                      allowSingleKindSelect
                      onClose={() => setSingleVaultReimportRecord(null)}
                      intakeLabel="1問記録の取り込み直し"
                      photoLabel="写真"
                      intakeKind="mixed"
                      problemIds={singleVaultReimportRecord.problemIds}
                      problems={problems}
                      existingRecord={singleVaultReimportRecord}
                      onSave={handleSaveCorrectionRecord}
                      onLoadExistingPhotos={handleLoadCorrectionPhotos}
                    />
                  )}
                </div>
              )}
                  </InactiveTabFreeze>
                </div>
              )}
            </>
          )}
        </div>

        {/* Tab 6: Main Content Layout for Problems */}
        <div className={`${activeTab === 'problems' ? 'flex-1 w-full p-3 sm:p-5 md:p-6 transition-all duration-300' : 'hidden'}`}>
          {visitedTabs.problems && (
            <InactiveTabFreeze isActive={activeTab === 'problems'}>
              {() => (
                <>
                  {/* 大きい検索画面（検索専用オーバーレイ）: 左リスト廃止の代わり。選んだら閉じてその問題の解説へ */}
                  {isProblemSearchOpen && (
                    <div
                      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200"
                      onClick={() => setIsProblemSearchOpen(false)}
                    >
                      <div
                        id="problem-search-overlay"
                        className="bg-white rounded-2xl shadow-2xl w-[97vw] max-w-[1500px] h-[94dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="p-3 border-b border-slate-100 flex items-center justify-between flex-shrink-0">
                          <span className="font-extrabold text-slate-800 text-sm flex items-center gap-1.5">
                            <Search className="w-4 h-4 text-blue-600" />
                            問題を検索
                          </span>
                          <button
                            type="button"
                            id="problem-search-close-btn"
                            onClick={() => setIsProblemSearchOpen(false)}
                            className="min-h-[44px] min-w-[44px] p-1.5 rounded-full text-slate-500 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="閉じる" aria-label="閉じる"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                        {/* 検索オーバーレイの浮き閉じるピル（v198〜。ヘッダーの✕と同じ動作） */}
                        <button
                          type="button"
                          data-testid="problem-search-floating-close"
                          onClick={() => setIsProblemSearchOpen(false)}
                          className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-[60] flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-indigo-600 text-white text-xs font-black shadow-lg shadow-indigo-600/25 hover:bg-indigo-700 active:scale-95 transition-all cursor-pointer no-print"
                        >
                          <X className="w-4 h-4" />
                          閉じる
                        </button>
                        <div className="flex-1 min-h-0 overflow-hidden p-2">
                          <ProblemList
                            pickerMode
                            problems={problems}
                            folders={folders}
                            activeProblemId={activeProblemId}
                            onSelectProblem={handleSelectProblemFromPicker}
                            onToggleWeak={handleToggleWeak}
                            onToggleFavorite={handleToggleFavorite}
                            onAddToReview={handleAddToReviewManual}
                            onNextAction={handleNextActionById}
                            onStartSingleExercise={handleStartSingleExerciseById}
                            nextActionRegisteredIds={nextActionRegisteredIds}
                            mistakeRiskLabels={mistakeRiskLabels}
                            onSetMasteryStatus={handleSetMasteryStatus}
                            onCycleMasteryStatus={handleCycleMasteryStatus}
                            onDeleteProblem={handleDeleteProblem}
                            onStartQuiz={handleStartQuizFromPicker}
                            tags={tags}
                            onUpdateTags={handleUpdateTags}
                            sources={sources}
                          />
                        </div>
                      </div>
                    </div>
                  )}

          {/* Main Problem Studio Column */}
          {/* 付箋メモは解説文中に差し込む形（v220〜）なので、解説列は常に全幅 */}
          <main
            className="w-full space-y-6 transition-all"
            data-testid="problem-main-column"
            style={{ marginLeft: 'auto', marginRight: 'auto' }}
          >
            
            {/* Global API Error Toast */}
            {apiError && (
              <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-xs font-semibold flex items-center justify-between transition-all shadow-sm">
                <div className="flex items-center space-x-2">
                  <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>{apiError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setApiError(null)}
                  className="text-red-400 hover:text-red-600 font-extrabold text-sm p-1"
                 aria-label="閉じる">
                  ✕
                </button>
              </div>
            )}

            {/* Active Analysis & Math Studio output block */}
            {activeProblem ? (
              <div id="active-problem-container" className="space-y-6">
                {(() => {
                  countRender('DetailSection');
                  return null;
                })()}

                {/* 前/次ナビ + 問題検索（左リスト廃止の代わり） */}
                <div id="detail-problem-nav" className="flex items-center justify-between gap-2 no-print">
                  <button
                    type="button"
                    id="detail-prev-problem-btn"
                    disabled={!detailNav.prevId}
                    onClick={() => detailNav.prevId && handleSelectProblem(detailNav.prevId)}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-slate-700 flex items-center gap-1 shadow-2xs transition-all enabled:hover:bg-blue-50 enabled:hover:text-blue-800 enabled:cursor-pointer disabled:opacity-40 active:scale-95"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>前の問題</span>
                  </button>
                  <span className="text-[11px] font-bold text-slate-500">
                    {detailNav.index >= 0 ? `${detailNav.index + 1} / ${detailNav.total}問` : `${detailNav.total}問`}
                  </span>
                  <button
                    type="button"
                    id="detail-next-problem-btn"
                    disabled={!detailNav.nextId}
                    onClick={() => detailNav.nextId && handleSelectProblem(detailNav.nextId)}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-slate-700 flex items-center gap-1 shadow-2xs transition-all enabled:hover:bg-blue-50 enabled:hover:text-blue-800 enabled:cursor-pointer disabled:opacity-40 active:scale-95"
                  >
                    <span>次の問題</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div ref={explanationRef} id="explanation-section" className="space-y-6 scroll-mt-20">
                
                {/* Active problem header metadata card */}
                {isEditingProblem ? (
                  <ProblemEditForm
                    problem={activeProblem}
                    tags={tags}
                    folders={folders}
                    sources={sources}
                    problems={problems}
                    onOpenSourceManagement={() => setIsSourceManagementOpen(true)}
                    onSave={onSaveProblemEditAndClose}
                    onCancel={() => setIsEditingProblem(false)}
                  />
                ) : (
                  <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs relative">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {/* 習得状況は今の状態の印だけ（v363）。変更は「次にどうする」の窓で */}
                        {(() => {
                          const curStatus = getMasteryStatus(activeProblem);
                          const cfg = MASTERY_CONFIGS[curStatus];
                          return (
                            <span
                              data-testid="active-problem-mastery-pill"
                              className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 border ${cfg.activePillClass}`}
                              title={`習得状況: ${cfg.label}（変更は「次にどうする」の窓で）`}
                            >
                              <span className="font-mono font-black">{cfg.symbol}</span>
                              <span>{cfg.label}</span>
                            </span>
                          );
                        })()}
                        {getProblemFolderIds(activeProblem).map((fId) => {
                          const f = folders.find((folder) => folder.id === fId);
                          if (!f) return null;
                          const colorConfig = getFolderColorConfig(f.color);
                          return (
                            <span
                              key={fId}
                              className={`text-[11px] border px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 shadow-2xs ${colorConfig.badgeBg} ${colorConfig.badgeText} ${colorConfig.badgeBorder}`}
                            >
                              <Folder className="w-3 h-3" />
                              <span>{f.name}</span>
                            </span>
                          );
                        })}
                        {activeProblem.university && (
                          <button
                            type="button"
                            onClick={() => handleFilterBySource(activeProblem.university)}
                            className="min-h-[44px] text-[11px] bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-800 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title={`🏛️「${activeProblem.university}」の問題で絞り込み`}
                          >
                            <School className="w-3 h-3 text-blue-600" />
                            <span>{activeProblem.university}</span>
                          </button>
                        )}
                        {parseProblemFields(activeProblem.field).map((tag, idx) => (
                          <span key={idx} className="text-[11px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-bold">
                            {tag}
                          </span>
                        ))}
                      </div>

                      <div data-testid="problem-header-actions" className="flex items-center gap-1.5 no-print flex-wrap">
                        {/* Favorite Heart Toggle Button */}
                        <button
                          type="button"
                          id="active-problem-favorite-toggle-btn"
                          onClick={() => handleToggleFavorite(activeProblem.id)}
                          className={`min-h-[44px] text-xs font-extrabold px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 border cursor-pointer active:scale-95 shadow-2xs touch-manipulation ${
                            activeProblem.isFavorite
                              ? 'bg-rose-50 text-rose-600 border-rose-300 ring-2 ring-rose-200'
                              : 'text-slate-700 hover:text-rose-600 bg-white hover:bg-rose-50 border-slate-200 hover:border-rose-300'
                          }`}
                          title={activeProblem.isFavorite ? "お気に入り（復習重点）から解除" : "お気に入り（復習重点）に登録"}
                          aria-label={activeProblem.isFavorite ? "お気に入り解除" : "お気に入り登録"}
                        >
                          <Heart className={`w-5 h-5 transition-transform ${activeProblem.isFavorite ? 'fill-rose-500 text-rose-500 scale-105' : 'text-slate-500'}`} />
                          <span className="hidden sm:inline">{activeProblem.isFavorite ? 'お気に入り' : 'お気に入り登録'}</span>
                        </button>

                        {/* Write Stuck Point Button (旧「復習に追加」を作り替え) */}
                        <button
                          type="button"
                          id="active-problem-write-stuck-btn"
                          onClick={() => handleWriteStuckMemo(activeProblem, 'manual')}
                          className="min-h-[44px] text-xs font-extrabold px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 border cursor-pointer active:scale-95 shadow-2xs touch-manipulation text-slate-700 hover:text-amber-700 bg-white hover:bg-amber-50 border-slate-200 hover:border-amber-300"
                          title="この問題で詰まった場所を書いて残す（ミス記録に並びます）"
                        >
                          <Crosshair className="w-4 h-4 text-amber-500" />
                          <span>ミス記録を書く</span>
                          {(stuckMemosByProblem.get(activeProblem.id) || []).length > 0 && (
                            <span className="text-[10px] font-extrabold bg-amber-500 text-white px-1.5 py-0.1 rounded">
                              {(stuckMemosByProblem.get(activeProblem.id) || []).length} 件
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          id="active-problem-single-exercise-btn"
                          data-testid="active-problem-single-exercise-btn"
                          onClick={() => void handleStartSingleExercise(activeProblem.id)}
                          className="min-h-[44px] text-xs font-extrabold px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 border cursor-pointer active:scale-95 shadow-2xs touch-manipulation text-white bg-violet-600 hover:bg-violet-700 border-violet-600"
                          title="この問題で1問演習を始める（答案まで・20分、タイマーは自動では始まりません）"
                        >
                          <Zap className="w-4 h-4 text-white" />
                          <span>1問演習</span>
                        </button>

                        {/* Next Action Button (「次にどうする？」窓を開く。旧「復習に入れる」の後継) */}
                        <button
                          type="button"
                          id="active-problem-own-review-btn"
                          data-testid="active-problem-own-review-btn"
                          onClick={() => handleAddToOwnReview(activeProblem)}
                          className="min-h-[44px] text-xs font-extrabold px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 border cursor-pointer active:scale-95 shadow-2xs touch-manipulation text-white bg-indigo-600 hover:bg-indigo-700 border-indigo-600"
                          title="この問題を次にどうするか決める（今すぐ1問演習／設計図・本番・1問の予約ボックス／復習ボックス／そのまま）"
                        >
                          <ListPlus className="w-4 h-4 text-white" />
                          <span><NextActionLabel problemId={activeProblem.id} /></span>
                          {(memoReservationProblemIds.has(activeProblem.id) ||
                            examReservationProblemIds.has(activeProblem.id) ||
                            singleReservationProblemIds.has(activeProblem.id) ||
                            ownReviewProblemIds.has(activeProblem.id)) && (
                            <span className="text-[10px] font-extrabold bg-white text-indigo-700 px-1.5 py-0.1 rounded">
                              登録済み
                            </span>
                          )}
                        </button>

                        {/* その他メニュー（v280）: ヘッダーは主3つ（お気に入り／ミス記録／次にどうする）だけ常時表示し、
                            残りはここへ。重複していた問題文コピー・再取り込み・If-Then保存・計算用紙も各1つに寄せた */}
                        <div className="relative">
                          <button
                            type="button"
                            id="active-problem-more-btn"
                            data-testid="active-problem-more-btn"
                            aria-haspopup="menu"
                            aria-expanded={isProblemMoreMenuOpen}
                            onClick={() => setIsProblemMoreMenuOpen((v) => !v)}
                            className="min-h-[44px] text-xs font-extrabold px-3 py-2 rounded-xl transition-all flex items-center gap-1.5 border cursor-pointer active:scale-95 shadow-2xs touch-manipulation text-slate-700 bg-white hover:bg-slate-50 border-slate-200"
                            title="この問題のその他の操作"
                          >
                            <MoreHorizontal className="w-4 h-4 text-slate-500" />
                            <span>その他</span>
                          </button>
                          {isProblemMoreMenuOpen && (
                            <>
                              <button
                                type="button"
                                aria-label="メニューを閉じる"
                                data-testid="problem-more-menu-backdrop"
                                onClick={() => setIsProblemMoreMenuOpen(false)}
                                className="fixed inset-0 z-30 cursor-default"
                              />
                              <div
                                role="menu"
                                data-testid="problem-more-menu"
                                className="absolute left-1/2 -translate-x-1/2 sm:left-auto sm:right-0 sm:translate-x-0 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-2xl shadow-xl p-2"
                              >
                                <p className="px-3 pt-1.5 pb-1 text-[11px] font-extrabold tracking-wide text-slate-600">この問題の操作</p>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-quick-copy-btn"
                                  onClick={handleCopyActiveProblemText}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="選択中の問題文をワンタップでクリップボードにコピー"
                                >
                                  {copiedProblemText ? <Check className="w-4 h-4 text-emerald-600 shrink-0" /> : <Copy className="w-4 h-4 text-slate-500 shrink-0" />}
                                  <span>{copiedProblemText ? '問題文コピー完了！' : '問題文コピー'}</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-send-ai-studio-btn"
                                  onClick={async () => {
                                    const prompt = generateHokudaiMarkdownAiPrompt(
                                      extractEffectiveProblemText(activeProblem) || activeProblem.problemText || '',
                                      activeProblem.field || '',
                                      'text',
                                      activeProblem.university || '北海道大学 理科'
                                    );
                                    try {
                                      await navigator.clipboard.writeText(prompt);
                                    } catch {
                                      const ta = document.createElement('textarea');
                                      ta.value = prompt;
                                      document.body.appendChild(ta);
                                      ta.select();
                                      document.execCommand('copy');
                                      document.body.removeChild(ta);
                                    }
                                    setCopiedAiStudioPrompt(true);
                                    setTimeout(() => setCopiedAiStudioPrompt(false), 2500);
                                    window.open('https://aistudio.google.com/u/2/prompts/new_chat', '_blank', 'noopener,noreferrer');
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="北海道大学 理科の箱 専属講師プロンプトをコピーして Google AI Studio を開く"
                                >
                                  {copiedAiStudioPrompt ? <Check className="w-4 h-4 text-emerald-600 shrink-0" /> : <ExternalLink className="w-4 h-4 text-slate-500 shrink-0" />}
                                  <span>{copiedAiStudioPrompt ? '送信完了！' : 'AI Studio へ送る'}</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-edit-prompt-btn"
                                  onClick={() => { setIsProblemMoreMenuOpen(false); setIsAiPromptEditorOpen(true); }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="AI解説プロンプトを編集・プレビュー"
                                >
                                  <Settings className="w-4 h-4 text-slate-500 shrink-0" />
                                  <span>プロンプトを編集</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-markdown-import-btn"
                                  onClick={() => {
                                    setIsProblemMoreMenuOpen(false);
                                    setMarkdownImportInitialMode('update');
                                    setIsMarkdownImportOpen(true);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="この問題の解説を新しいMarkdownで再取り込み・上書き"
                                >
                                  <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                                  <span>解説を再取り込み</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-download-gemini-btn"
                                  onClick={() => { setIsProblemMoreMenuOpen(false); handleDownloadActiveProblemGemini(folders); }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="この問題をGoogleドライブやNotebookLMのAI検索用に最適化されたMarkdown (.md) で保存"
                                >
                                  <Bot className="w-4 h-4 text-slate-500 shrink-0" />
                                  <span>Gemini用保存 (.md)</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-scratchpad-btn"
                                  onClick={() => { setIsProblemMoreMenuOpen(false); setIsScratchpadOpen(true); }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="Apple Pencilやスタイラスペンで全画面の手書き計算用紙（下書き）を開く"
                                >
                                  <PenTool className="w-4 h-4 text-slate-500 shrink-0" />
                                  <span>手書き計算用紙</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-ifthen-btn"
                                  onClick={() => { setIsProblemMoreMenuOpen(false); handleSaveIfThenFromProblem(activeProblem); }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                  title="解説の第6章「読み方の型」からIf-Thenを抽出して型メモに保存"
                                >
                                  <Sparkles className="w-4 h-4 text-slate-500 shrink-0" />
                                  <span>If-Thenルールを型メモに保存</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  id="active-problem-edit-btn"
                                  onClick={() => { setIsProblemMoreMenuOpen(false); setIsEditingProblem(true); }}
                                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-[13px] font-bold text-slate-800 hover:bg-slate-50 cursor-pointer text-left"
                                >
                                  <Edit3 className="w-4 h-4 text-slate-500 shrink-0" />
                                  <span>問題を編集</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Prominent Problem Statement (Text / LaTeX) */}
                    <div className="problem-statement-box bg-blue-50/40 p-3.5 sm:p-4 rounded-xl border border-blue-100/90 text-slate-800 text-sm sm:text-base leading-relaxed font-sans space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold text-blue-900 border-b border-blue-100 pb-1 mb-1.5">
                        <span className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                          <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                          <span>📝 1. 問題の再掲</span>
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Fullscreen Problem Statement Trigger */}
                          <button
                            type="button"
                            id="active-problem-fullscreen-btn"
                            onClick={() => setIsFullscreenProblemOpen(true)}
                            className="min-h-[44px] text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-white hover:bg-blue-100/80 text-blue-700 hover:text-blue-900 border-blue-200 flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95"
                            title="問題文だけを全画面で大きく集中表示"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-blue-600" />
                            <span>大画面表示</span>
                          </button>
                          <button
                            type="button"
                            id="active-problem-back-to-meta-rules-btn"
                            onClick={() => {
                              sessionStorage.setItem('science_meta_pending_restore', 'true');
                              handleTabChange('metaRules');
                            }}
                            className="min-h-[44px] text-[11px] font-bold px-2.5 py-0.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-95"
                            title="読み方の型の前回表示していたところに戻る"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-purple-600" />
                            <span>読み方の型に戻る</span>
                          </button>
                        </div>
                      </div>
                      <div className="problem-statement-body">
                        <RenderMarkdown text={extractEffectiveProblemText(activeProblem) || activeProblem.title || '（問題文が未設定です）'} />
                      </div>
                    </div>
                  </div>
                )}


                {/* 問題の図（図/写真）。問題の一部として、隠す場所・ピンを直接触れる */}
                {activeProblem.problemFile?.data && (
                  <section id="problem-figure-anchor" className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="material-figure-section">
                    <h3 className="mb-1 text-sm font-bold text-slate-800">問題の図</h3>
                    <p className="mb-3 text-xs font-bold text-slate-500" data-testid="figure-tool-guidance">
                      {figureToolGuidance(problemSubject(activeProblem))}
                    </p>
                    <div className="flex justify-center">
                      <FigureMaskImage
                        problemId={activeProblem.id}
                        src={activeProblem.problemFile.data}
                        alt={activeProblem.problemFile.name || activeProblem.title || '問題の図'}
                        masks={activeProblem.figureMasks}
                        pins={problemFigurePins(activeProblem.figurePins)}
                        strokes={activeProblem.figureStrokes}
                        overlaySrc={activeProblem.answerFigureFile?.data || undefined}
                        overlayAlt={activeProblem.answerFigureFile?.name || '正解図'}
                        foldTools
                        onChangeAnnotations={handleUpdateProblemFigureAnnotations}
                        onOpenLightbox={() => {
                          setLightboxImage(activeProblem.problemFile!.data);
                          setLightboxTitle(activeProblem.problemFile!.name || activeProblem.title || '問題の図');
                        }}
                      />
                    </div>
                    <details className="mt-3" data-testid="answer-figure-auxiliary">
                      <summary className="flex min-h-[44px] cursor-pointer items-center justify-center text-xs font-bold text-slate-500">補助：正解図の入れ替え</summary>
                    <div className="mt-2 flex items-center justify-center gap-2 flex-wrap">
                      <label className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-xl font-bold cursor-pointer border text-xs bg-white hover:bg-slate-100 text-slate-700 border-slate-200">
                        {activeProblem.answerFigureFile?.data ? '解説側の図（正解図）を差し替える' : '解説側の図（正解図）を入れる'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          data-testid="answer-figure-input"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const payload = await compressAndResizeImage(file, file.name || '正解図.jpg', 1600, 0.8);
                              handleUpdateProblemAnswerFigure(activeProblem.id, payload);
                            } catch {
                              // 読み込めない画像は入れない（問題の図はそのまま）
                            }
                          }}
                        />
                      </label>
                      {activeProblem.answerFigureFile?.data && (
                        <button
                          type="button"
                          onClick={() => handleUpdateProblemAnswerFigure(activeProblem.id, null)}
                          className="min-h-[44px] px-3 py-1 rounded-xl font-bold cursor-pointer border text-xs bg-white hover:bg-rose-50 text-rose-600 border-slate-200"
                        >
                          正解図を消す
                        </button>
                      )}
                    </div>
                    </details>
                  </section>
                )}

                {/* 科目別の解く順（v40）: 問題・図の直後、解説の前に次の一手だけ。
                    化学は計算用紙、生物は論述提出（補助を開く）、物理・地学は図へ。
                    答え・採点観点は出さない。図と小さい単位は補助のまま。 */}
                <SubjectSolvingFlow
                  problem={activeProblem}
                  onOpenScratchpad={() => setIsScratchpadOpen(true)}
                  onOpenDiscourse={() => {
                    const aux = document.getElementById('problem-auxiliary-anchor') as HTMLDetailsElement | null;
                    if (aux) aux.open = true;
                    document.getElementById('bio-discourse-anchor')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  onScrollToFigure={() => {
                    document.getElementById('problem-figure-anchor')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                />

                {/* 1. Thought Process Installation Manual Output */}
                {activeProblem.analysisResult ? (
                  <section aria-label="解説" data-testid="problem-explanation-section">
                    <h3 className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-800">解説</h3>
                  <div className="explanation-card mt-3 bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="flex items-center space-x-2">
                        <Sparkles className="w-4 h-4 text-blue-600" />
                        <h4 className="font-extrabold text-slate-600 text-[11px] tracking-wide">理科の箱 解説マニュアル</h4>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {(() => {
                          const decision = decideVaultJump(
                            vaultEntriesForProblem(correctionRecords, activeProblem.id)
                          );
                          if (decision.type === 'none') return null;
                          return (
                            <span className="relative inline-flex">
                              <button
                                type="button"
                                data-testid="explanation-to-vault-btn"
                                onClick={() => {
                                  if (decision.type === 'direct') {
                                    handleOpenVaultPart(decision.entry.recordId, activeProblem.id);
                                  } else {
                                    setVaultJumpListOpen((v) => !v);
                                  }
                                }}
                                className="min-h-[44px] text-xs font-extrabold px-3.5 py-2 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 cursor-pointer active:scale-95 touch-manipulation"
                                title="この問題の保管庫の添削へ移動する"
                              >
                                保管庫の添削へ{decision.type === 'choose' ? `（${decision.entries.length}件）` : ''}
                              </button>
                              {decision.type === 'choose' && vaultJumpListOpen && (
                                <span className="absolute right-0 top-full mt-1.5 z-40 w-52 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 block">
                                  {decision.entries.map((e) => (
                                    <button
                                      key={e.recordId}
                                      type="button"
                                      data-testid={`explanation-to-vault-${e.recordId}`}
                                      onClick={() => {
                                        setVaultJumpListOpen(false);
                                        handleOpenVaultPart(e.recordId, activeProblem.id);
                                      }}
                                      className="min-h-[44px] w-full text-left px-3 py-2 rounded-xl text-xs font-extrabold text-slate-700 hover:bg-teal-50 cursor-pointer"
                                    >
                                      {e.label}の添削へ
                                    </button>
                                  ))}
                                </span>
                              )}
                            </span>
                          );
                        })()}
                        <ReadingTextSettings />
                      </div>
                    </div>
                    {explanationAnchorNotFound === activeProblem.id && (
                      <p
                        data-testid="explanation-anchor-not-found"
                        className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"
                      >
                        該当箇所が見つかりませんでした。解説が上書きされて、目印の引用と章見出しがどちらも無くなっている可能性があります。
                        <button
                          type="button"
                          onClick={() => setExplanationAnchorNotFound(null)}
                          className="ml-2 underline cursor-pointer"
                        >
                          閉じる
                        </button>
                      </p>
                    )}
                    
                    <ExplanationSearch
                      key={activeProblem.id}
                      problemId={activeProblem.id}
                      text={activeProblem.analysisResult}
                    />
                    <div data-explanation-body="" data-problem-id={activeProblem.id} className="explanation-reading-body">
                      <AnalysisSectionsView text={activeProblem.analysisResult} progressive={true} />
                    </div>
                  </div>
                  </section>
                ) : (
                  <div className="bg-gradient-to-br from-blue-50/70 via-indigo-50/50 to-white rounded-2xl border border-blue-200/90 shadow-2xs p-5 sm:p-6 text-center space-y-3">
                    <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center mx-auto shadow-sm">
                      <Sparkles className="w-5 h-5 text-blue-100" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-sm sm:text-base font-extrabold text-slate-800">
                        この問題にはまだ解説が登録されていません
                      </h4>
                      <p className="text-xs text-slate-500 max-w-md mx-auto font-sans">
                        AI（ChatGPT / Claude / Gemini / DeepSeekなど）が出力したMarkdown形式の解説本文をコピーして、そのまま貼り付けて取り込むことができます。
                      </p>
                    </div>
                    <div className="pt-1 text-left">
                      <ExplanationApiGeneratePanel
                        problem={activeProblem}
                        inboxContext={{ problems, sources, folders, tags }}
                        onAddExplanationInboxItem={musePatrolHook.addExplanationInboxItem}
                      />
                    </div>
                    <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        id="empty-explanation-markdown-import-btn"
                        onClick={() => {
                          setMarkdownImportInitialMode('update');
                          setIsMarkdownImportOpen(true);
                        }}
                        className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold rounded-xl shadow-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>解説を取り込む (Markdown)</span>
                      </button>
                      <button
                        type="button"
                        id="empty-explanation-send-ai-studio-btn"
                        onClick={async () => {
                          const prompt = generateHokudaiMarkdownAiPrompt(
                            extractEffectiveProblemText(activeProblem) || activeProblem.problemText || '',
                            activeProblem.field || '',
                            'text',
                            activeProblem.university || '北海道大学 理科'
                          );
                          try {
                            await navigator.clipboard.writeText(prompt);
                          } catch {
                            const ta = document.createElement('textarea');
                            ta.value = prompt;
                            document.body.appendChild(ta);
                            ta.select();
                            document.execCommand('copy');
                            document.body.removeChild(ta);
                          }
                          window.open('https://aistudio.google.com/u/2/prompts/new_chat', '_blank', 'noopener,noreferrer');
                        }}
                        className="min-h-[44px] px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-sm font-bold rounded-xl border border-indigo-200 shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                        title="理科の箱 専属講師プロンプトをコピーしてAI Studioを開く"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-indigo-600" />
                        <span>AI Studio で解説を作成</span>
                      </button>
                      <button
                        type="button"
                        id="empty-explanation-edit-prompt-btn"
                        onClick={() => setIsAiPromptEditorOpen(true)}
                        className="min-h-[44px] px-4 py-2.5 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-sm font-bold rounded-xl border border-indigo-200 shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                        title="AI解説プロンプトを編集・カスタマイズ"
                      >
                        <Settings className="w-3.5 h-3.5 text-indigo-600" />
                        <span>プロンプト編集</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 主導線の次の一手（v41）: 解説を読んだ場所でミスを残せる。
                    記録がまだ無い問題でもここから書け、上まで戻らなくてよい。 */}
                <section aria-label="解いた後の次の一手" data-testid="problem-main-route-next"
                  className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                  <p className="text-sm font-black text-slate-800">{activeProblem.analysisResult ? '解いて解説を読んだら、ミスを残す' : '解いたら、詰まった所をミスに残す（解説は後から足せる）'}</p>
                  <p className="mt-0.5 text-xs font-bold text-slate-500">どこで・どう落としたかを1行残すと、巡回が次の提案に使う。</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button type="button" data-testid="problem-main-route-mistake"
                      onClick={() => handleWriteStuckMemo(activeProblem, 'manual')}
                      className="min-h-[44px] flex-1 min-w-[150px] rounded-full bg-amber-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-2xs hover:bg-amber-700 active:scale-[0.98] cursor-pointer">
                      ミス記録を書く
                    </button>
                    <button type="button" data-testid="problem-main-route-review"
                      onClick={() => handleAddToOwnReview(activeProblem)}
                      className="min-h-[44px] flex-1 min-w-[150px] rounded-full border border-indigo-300 bg-white px-4 py-2.5 text-sm font-extrabold text-indigo-700 hover:bg-indigo-50 active:scale-[0.98] cursor-pointer">
                      次にどうするか決める
                    </button>
                  </div>
                </section>

                {/* ミス記録（解説から選んだ段落＋自分のコメント。気づきメモの下。記録がある時だけ出る） */}
                <SelectedMistakesSection
                  records={selectedMistakesHook.records.filter((r) => r.problemId === activeProblem.id)}
                  onDelete={selectedMistakesHook.removeRecord}
                  onUpdateComment={selectedMistakesHook.updateComment}
                  onUpdateQuote={selectedMistakesHook.updateQuote}
                />

                {/* ミスりそう（内部AI判定。当たったパターンがある時だけ出る） */}
                <MistakeRiskSection judgment={activeMistakeJudgment} doc={mistakePatternsHook.doc} />

                {/* 実戦ミス記録（この問題に紐づいた模試・過去問の振り返り。記録がある時だけ出る） */}
                <MistakeRecordsSection
                  records={mistakeRecordsHook.records.filter((r) => r.problemId === activeProblem.id)}
                  onDelete={mistakeRecordsHook.removeRecord}
                />

                {/* 答案写真と詰まった所のピン（v34）: 解く→解説→ミスの直後に置く。
                    写真が無い時は1行に畳み、入れる操作を必須にしない。全科目同じ場所。
                    保存先は既存の whiteOutputPhotoFile、ピンは既存 figurePins の
                    answerpin_ 接頭辞で問題の図のピンと分ける。 */}
                <details
                  className="group"
                  data-testid="answer-photo-section"
                  open={!!activeProblem.whiteOutputPhotoFile?.data}
                >
                  <summary className="cursor-pointer rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700">
                    自分の答案写真と詰まった所{activeProblem.whiteOutputPhotoFile?.data ? '' : '（任意・紙で解いたら撮って残せる）'}
                  </summary>
                  <section className="mt-3 rounded-2xl border border-slate-200 bg-white p-4" data-testid="white-output-photo-section">
                    <p className="mb-3 text-xs font-bold text-slate-500">
                      紙や白紙で解いた答案を撮って戻すと、この問題に紐づいて残る。詰まった所にはピンを刺せる（1行だけ。書かなくてもよい）。
                    </p>
                    {activeProblem.whiteOutputPhotoFile?.data && (
                      <div className="mb-3 flex justify-center">
                        <FigureMaskImage
                          problemId={activeProblem.id}
                          src={activeProblem.whiteOutputPhotoFile.data}
                          alt={activeProblem.whiteOutputPhotoFile.name || '答案写真'}
                          pins={answerPhotoPins(activeProblem.figurePins)}
                          pinOnly
                          onChangeAnnotations={(pid, _masks, nextPins) =>
                            handleUpdateProblemFigureAnnotations(
                              pid,
                              activeProblem.figureMasks || [],
                              mergeAnswerPhotoPins(activeProblem.figurePins, nextPins),
                              activeProblem.figureStrokes || [],
                            )}
                          onOpenLightbox={() => {
                            setLightboxImage(activeProblem.whiteOutputPhotoFile!.data);
                            setLightboxTitle(activeProblem.whiteOutputPhotoFile!.name || '答案写真');
                          }}
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <label className="min-h-[44px] inline-flex items-center px-3 py-1 rounded-xl font-bold cursor-pointer border text-xs bg-white hover:bg-slate-100 text-slate-700 border-slate-200">
                        {activeProblem.whiteOutputPhotoFile?.data ? '答案写真を差し替える' : '答案写真を入れる'}
                        <input type="file" accept="image/*" className="hidden" data-testid="white-output-photo-input"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const payload = await compressAndResizeImage(file, file.name || '答案写真.jpg', 1600, 0.8);
                              handleUpdateProblemWhiteOutputPhoto(activeProblem.id, payload);
                            } catch { /* 読み込めない画像は入れない */ }
                          }} />
                      </label>
                      {activeProblem.whiteOutputPhotoFile?.data && (
                        <button type="button"
                          onClick={() => handleUpdateProblemWhiteOutputPhoto(activeProblem.id, null)}
                          className="min-h-[44px] px-3 py-1 rounded-xl font-bold cursor-pointer border text-xs bg-white hover:bg-rose-50 text-rose-600 border-slate-200">
                          答案写真を消す
                        </button>
                      )}
                    </div>
                  </section>
                </details>

                {/* 未見問題へ移す練習（v32）: 解く→解説→ミスの後に置く。図と小さい単位は補助のまま */}
                <TransferPracticeSection
                  key={activeProblem.id}
                  problem={activeProblem}
                  onWriteMistake={(p) => handleWriteStuckMemo(p, 'manual')}
                />


                {/* 問題の画面から直接トーク（v208〜）: 問題ID付きでトークに積み、巡回が文脈付きで読む。
                    v366: 閉じている時は初手トレーニングと同じ細さの1行（px-3 py-2）でそのすぐ下に並べる。
                    開いた後の入力・送信・送信済み表示の流れは従来通り。 */}
                <div className={problemTalkOpen ? 'bg-white p-3.5 sm:p-4 rounded-2xl border border-indigo-200/90 shadow-2xs no-print' : 'flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-2xl border border-indigo-200/90 shadow-2xs no-print'} data-testid="problem-talk-box">
                  {!problemTalkOpen ? (
                    <>
                      {problemTalkSent ? (
                        <p className="flex items-center gap-1.5 min-w-0 text-xs font-bold text-emerald-700" data-testid="problem-talk-sent" title="トークに送りました。返事は次の巡回の時に付きます。">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span className="truncate">トークに送りました。返事は次の巡回の時に付きます。</span>
                        </p>
                      ) : (
                        <h4 className="flex items-center gap-1.5 min-w-0 font-extrabold text-slate-600 text-xs tracking-wide">
                          <Bot className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span className="truncate">巡回のMuseへ質問</span>
                        </h4>
                      )}
                      <button
                        type="button"
                        onClick={() => { setProblemTalkOpen(true); setProblemTalkSent(false); }}
                        className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold shadow-xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer min-h-[44px] shrink-0"
                        data-testid="problem-talk-open"
                      >
                        この問題について聞く
                      </button>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold text-slate-500">
                        「{activeProblem.title}」について、巡回のMuseへ聞く。返事は次の巡回の時にトークへ付きます。
                      </p>
                      <textarea
                        value={problemTalkDraft}
                        onChange={(e) => setProblemTalkDraft(e.target.value)}
                        rows={3}
                        placeholder="どこで詰まったか、何が分からないかを書く"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-indigo-400"
                        data-testid="problem-talk-input"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!problemTalkDraft.trim()}
                          onClick={() => {
                            musePatrolHook.addTalkMessage(problemTalkDraft, 'user', {
                              problemId: activeProblem.id,
                              problemTitle: activeProblem.title,
                            });
                            setProblemTalkDraft('');
                            setProblemTalkSent(true);
                            setProblemTalkOpen(false);
                          }}
                          className="min-h-[44px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold cursor-pointer active:scale-95 disabled:opacity-40"
                          data-testid="problem-talk-send"
                        >
                          送る
                        </button>
                        <button
                          type="button"
                          onClick={() => setProblemTalkOpen(false)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-xs font-black cursor-pointer active:scale-95"
                          data-testid="problem-talk-cancel"
                        >
                          やめる
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <details id="problem-auxiliary-anchor" className="group" data-testid="problem-auxiliary-section">
                  <summary className="flex min-h-[44px] cursor-pointer items-center rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-600">補助（小さい単位・論述）</summary>
                  <div className="mt-3 space-y-4">
                <SmallUnitsSection problem={activeProblem} onChange={handleUpdateProblemSmallUnits} />
                <BioDiscourseShelf problem={activeProblem} onChangeSubmissions={handleUpdateProblemDiscourseSubmissions} onProposeKnowledgeCards={handleProposeBioKnowledgeCards} />

                {/* 突破口クイズの入口は消した（下タブ「その他」にも出さない。データ・画面は消していない） */}

                  </div>
                </details>

                <SubjectPayloadView payload={activeProblem.subjectPayload} className="rounded-2xl border border-slate-200 bg-white p-4 empty:hidden" />

                {/* 類題・型メモのおすすめは補助として畳む */}
                <details className="group" data-testid="problem-recommendations-fold">
                  <summary className="flex min-h-[44px] cursor-pointer items-center rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-600">補助：似た問題・型メモ</summary>
                  <div className="mt-3">
                <ProblemRecommendations
                  problem={activeProblem}
                  problems={problems}
                  notes={crossNotes}
                  onSaveDecisionRefinement={(refinement) =>
                    handleUpdateProblemDecision(activeProblem.id, refinement)
                  }
                  onSaveSimilarRefinement={(refinement) =>
                    handleUpdateProblemSimilar(activeProblem.id, refinement)
                  }
                  onSelectProblem={handleSelectProblem}
                  onOpenNote={(noteId) => {
                    setActiveCrossNoteId(noteId);
                    setActiveTab('crossNotes');
                  }}
                />
                  </div>
                </details>

                {/* 紐づいたノート・解法（v362）: 経験則ノートと解法インデックスの
                    相互リンク2枚を1つにまとめ、最初は1行に畳む。開くと切替ボタンで
                    どっちか選んで、選んだ側の新規作成と紐づいたものだけが出る。 */}
                {!linkedFoldOpen ? (
                  <button
                    type="button"
                    data-testid="linked-fold-open"
                    aria-expanded={false}
                    onClick={() => setLinkedFoldOpen(true)}
                    className="w-full flex items-center gap-2 px-4 py-3 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-500/10 via-indigo-500/10 to-blue-500/10 text-left cursor-pointer hover:bg-amber-50/60"
                    title="紐づいた型メモ・手順メモを開く"
                  >
                    <ChevronRight className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="sr-only" data-jump-heading>型メモとの相互リンク</span>
                    <span className="sr-only" data-jump-heading>手順メモとの相互リンク</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-black text-slate-900">紐づいた型メモ・手順メモ</span>
                      <span className="block text-[11px] text-slate-500">
                        型メモ {problemLinkedNotes.length}件 ／ 手順メモ {problemLinkedThemes.length}件
                      </span>
                    </span>
                  </button>
                ) : (
                  <div data-testid="linked-fold-card" className="bg-gradient-to-r from-amber-500/10 via-indigo-500/10 to-blue-500/10 border border-amber-200/80 rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-xl p-0.5 bg-white/80 border border-amber-200">
                        <button
                          type="button"
                          data-testid="linked-side-notes"
                          data-jump-heading
                          aria-pressed={linkedSide === 'notes'}
                          onClick={() => setLinkedSide('notes')}
                          className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                            linkedSide === 'notes'
                              ? 'bg-amber-500 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-amber-900'
                          }`}
                        >
                          型メモ {problemLinkedNotes.length}件
                        </button>
                        <button
                          type="button"
                          data-testid="linked-side-dict"
                          data-jump-heading
                          aria-pressed={linkedSide === 'dict'}
                          onClick={() => setLinkedSide('dict')}
                          className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                            linkedSide === 'dict'
                              ? 'bg-orange-700 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-amber-900'
                          }`}
                        >
                          手順メモ {problemLinkedThemes.length}件
                        </button>
                      </div>
                      <button
                        type="button"
                        data-testid="linked-fold-close"
                        aria-expanded={true}
                        onClick={() => setLinkedFoldOpen(false)}
                        className="px-2 py-0.5 rounded-full text-[11px] font-black bg-white text-slate-600 border border-slate-300 flex items-center gap-0.5 cursor-pointer"
                        title="紐づいたノート・解法を畳む"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>畳む</span>
                      </button>
                    </div>

                    {linkedSide === 'notes' ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleCreateNewCrossNote(activeProblem.id)}
                            className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>新規手動作成</span>
                          </button>
                        </div>
                        {problemLinkedNotes.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {problemLinkedNotes.map((note) => (
                              <button
                                key={note.id}
                                type="button"
                                onClick={() => {
                                  setActiveCrossNoteId(note.id);
                                  setActiveTab('crossNotes');
                                }}
                                className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-amber-50/70 border border-amber-200/90 rounded-xl text-xs font-bold text-slate-800 hover:text-amber-900 transition-all flex items-center gap-1.5 shadow-2xs group cursor-pointer"
                              >
                                <Notebook className="w-3.5 h-3.5 text-amber-600" />
                                <span className="truncate max-w-[200px]">{note.title || '無題の型メモ'}</span>
                                <ExternalLink className="w-3 h-3 text-slate-500 group-hover:text-amber-600" />
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 bg-white/70 rounded-xl p-2.5 border border-dashed border-amber-200/60">
                            💡 まだこの問題に紐付いた型メモはありません。「新規手動作成」を押すと、この問題を紐付けた状態で新しい型メモを記録できます。
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleCreateNewSolutionTheme(activeProblem.id)}
                            className="min-h-[44px] px-3.5 py-1.5 bg-orange-700 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>新規手順メモを登録</span>
                          </button>
                        </div>
                        {problemLinkedThemes.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {problemLinkedThemes.map((theme) => (
                              <button
                                key={theme.id}
                                type="button"
                                onClick={() => {
                                  setActiveSolutionThemeId(theme.id);
                                  setActiveTab('solutionDict');
                                }}
                                className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-amber-50/70 border border-amber-200/90 rounded-xl text-xs font-bold text-slate-800 hover:text-amber-900 transition-all flex items-center gap-1.5 shadow-2xs group cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                                <span className="truncate max-w-[200px]">{theme.title || theme.themeTitle || '無題の手順メモ'}</span>
                                <ExternalLink className="w-3 h-3 text-slate-500 group-hover:text-amber-600" />
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 bg-white/70 rounded-xl p-2.5 border border-dashed border-amber-200/60">
                            💡 まだこの問題に紐付いた手順メモはありません。「新規手順メモを登録」を押すと、この問題を紐付けた状態で新しい手順の型を記録できます。
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* 外部AIとの質問履歴は補助として畳む */}
                <details className="group" data-testid="problem-chat-fold">
                  <summary className="flex min-h-[44px] cursor-pointer items-center rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-600">補助：外部AIとの質問履歴</summary>
                  <div className="mt-3">
                <ChatSection
                  chatHistory={activeProblem.chatHistory || []}
                  problem={activeProblem}
                  questionQuotes={selectedQuestionQuotes}
                  onAddQuestionQuote={(quote) =>
                    setSelectedQuestionQuotes((prev) =>
                      prev.includes(quote) ? prev : [...prev, quote]
                    )
                  }
                  onRemoveQuestionQuote={(index) =>
                    setSelectedQuestionQuotes((prev) => prev.filter((_, i) => i !== index))
                  }
                  onClearQuestionQuotes={() => setSelectedQuestionQuotes([])}
                  onAddExternalExchange={handleAddExternalExchange}
                  onDeleteMessage={handleDeleteChatMessage}
                  onEditMessage={handleEditChatMessage}
                  onClearHistory={handleClearChatHistory}
                  problemTitle={activeProblem.title}
                  onOpenLightbox={(data, title) => {
                    setLightboxImage(data);
                    setLightboxTitle(title);
                  }}
                />
                  </div>
                </details>

              </div>
            </div>
            ) : (
              <div className="text-center py-16 px-4 bg-white rounded-3xl border border-dashed border-slate-300 shadow-2xs space-y-3 max-w-lg mx-auto my-8">
                <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                  <BookOpen className="w-8 h-8 stroke-1.5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-800">問題が選択されていません</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    問題一覧から解く問題を選ぶか、外部AIの解説JSONを取り込んでください。
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMarkdownImportInitialMode('new');
                      setIsMarkdownImportOpen(true);
                    }}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold shadow-sm inline-flex items-center gap-2 transition-all cursor-pointer border border-indigo-500/40 active:scale-95"
                    title="外部AI（ChatGPT / Claude等）の解説を取り込む（Markdown / JSON）"
                  >
                    <Bot className="w-4 h-4 text-cyan-300" />
                    <span>外部AI解説を取り込む</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('materials')}
                    className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-extrabold shadow-sm inline-flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>問題一覧へ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsProblemSearchOpen(true)}
                    className="min-h-[44px] px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-sm inline-flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  >
                    <Search className="w-4 h-4" />
                    <span>問題を検索する</span>
                  </button>
                </div>
              </div>
            )}

          </main>
                </>
              )}
            </InactiveTabFreeze>
          )}
        </div>

        {/* Global Floating Selection Quote Toolbar for Pinpoint Math & Text Extraction */}
        <SelectionQuoteToolbar
          targetSelector="#explanation-section, #principles-dictionary-section, [data-quote-container]"
          onAddToProblemMemo={handleAddQuoteToProblemMemo}
          onSetQuestionQuote={(quote, probId) => {
            if (probId && probId !== activeProblemId) {
              setActiveProblemId(probId);
            }
            setSelectedQuestionQuotes((prev) =>
              prev.includes(quote) ? prev : [...prev, quote]
            );
          }}
          onSetCorrectionQuote={(quote, target) => {
            setCorrectionQuoteTarget({ ...target, quote, nonce: Date.now() });
            setActiveTab('vault');
          }}
          onMakeCorrectionMistakeRecord={(quote, target) => {
            // 保管庫の添削からミス記録（v193）。問題セクションの引用だけが対象
            // （全体講評などレコード全体の文章は sectionIdx=null で届かない）。
            // 解説から作るミス記録と同じ下書き・同じ保存先を使う。
            if (target.sectionIdx === null || !quote.trim()) return;
            const record = correctionRecords.find((r) => r.id === target.recordId);
            const section = record?.sections?.[target.sectionIdx];
            const pid = section?.problemId;
            if (!record || !pid) return;
            const dateStr = new Date(record.createdAt).toLocaleDateString('ja-JP');
            const heading = (section.heading || '').trim() || `第${target.sectionIdx + 1}問`;
            setMistakeQuoteDraft({
              problemId: pid,
              quoteText: quote,
              sectionTitle: `保管庫の添削（${dateStr}・${heading}）`,
              sectionIndex: target.sectionIdx,
              comment: '',
            });
          }}
          onSetMuseQuote={(quote, target) => {
            setMuseQuoteTarget({ ...target, quote, nonce: Date.now() });
          }}
          onAddSideMemo={(quote, probId, section, options) => {
            const pid = probId || activeProblemId;
            if (!pid || !quote.trim()) return;
            if (pid !== activeProblemId) setActiveProblemId(pid);
            const created = sideMemosHook.addMemo({
              problemId: pid,
              sectionTitle: section?.sectionTitle ?? null,
              sectionIndex: section?.sectionIndex ?? 0,
              quoteText: quote,
              // 質疑応答ノートからの引用は引用元の印を残す（v212〜、巡回が文脈を取り違えないため）
              ...(section?.source === 'chat' ? { source: 'chat' as const } : {}),
              // 引用箇所の前後の文脈（v213〜、位置特定用）
              ...(section?.anchorBefore ? { anchorBefore: section.anchorBefore } : {}),
              ...(section?.anchorAfter ? { anchorAfter: section.anchorAfter } : {}),
            });
            if (created) {
              // 「Museに聞く（後で）」を選んだ時はそのまま助けを依頼する（v253〜）
              if (options?.requestHelp) sideMemosHook.requestHelp(created.id);
              // 一覧ではなく、引用した段落の直後の差し込みを開く（v220〜）
              setSideMemoFocusId(created.id);
              setSideMemoOpen(false);
              setExpandedSideMemoId(created.id);
            }
          }}
          reselectMode={!!reselectSideMemoId}
          onReselectSideMemo={(quote, probId, section) => {
            const targetId = reselectSideMemoId;
            if (!targetId || !quote.trim()) return;
            sideMemosHook.updateMemo(targetId, {
              quoteText: quote,
              sectionTitle: section?.sectionTitle ?? null,
              sectionIndex: section?.sectionIndex ?? 0,
              source: section?.source === 'chat' ? ('chat' as const) : undefined,
              anchorBefore: section?.anchorBefore || '',
              anchorAfter: section?.anchorAfter || '',
            });
            setReselectSideMemoId(null);
            setExpandedSideMemoId(targetId);
            // 範囲変更後は新しい文の位置へ寄せる
            setSideMemoFocusRequest({ id: targetId, nonce: Date.now() });
          }}
          onMakeMistakeRecord={(quote, probId, section) => {
            const pid = probId || activeProblemId;
            if (!pid || !quote.trim()) return;
            setMistakeQuoteDraft({
              problemId: pid,
              quoteText: quote,
              sectionTitle: section?.sectionTitle ?? null,
              sectionIndex: section?.sectionIndex ?? 0,
              comment: '',
            });
          }}
        />

        {/* 選択式ミス記録のコメント入力（引用ツールバーから開く） */}
        {mistakeQuoteDraft && (
          <div
            data-mistake-quote-editor=""
            className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-3"
            onClick={() => setMistakeQuoteDraft(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-4 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-rose-700">ミス記録として保存</span>
                <button
                  type="button"
                  onClick={() => setMistakeQuoteDraft(null)}
                  className="text-slate-500 hover:text-slate-600 cursor-pointer"
                  title="閉じる" aria-label="閉じる"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>
              {mistakeQuoteDraft.sectionTitle && (
                <span className="inline-block text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-100 px-1.5 py-0.5 rounded">
                  {mistakeQuoteDraft.sectionTitle}
                </span>
              )}
              <div className="text-[11px] leading-relaxed text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 max-h-36 overflow-y-auto whitespace-pre-wrap break-words">
                {mistakeQuoteDraft.quoteText}
              </div>
              <textarea
                data-mistake-quote-comment=""
                value={mistakeQuoteDraft.comment}
                onChange={(e) => setMistakeQuoteDraft((prev) => (prev ? { ...prev, comment: e.target.value } : prev))}
                placeholder="自分のコメント（任意）：どう間違えたか、正しい段落との違いなど"
                rows={3}
                className="w-full text-xs leading-relaxed border border-rose-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-rose-300 focus:border-rose-300"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-mistake-quote-save=""
                  onClick={handleSaveMistakeQuoteDraft}
                  className="min-h-[44px] px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
                >
                  保存する
                </button>
                <button
                  type="button"
                  onClick={() => setMistakeQuoteDraft(null)}
                  className="min-h-[44px] px-3 py-2 bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
                >
                  キャンセル
                </button>
                <span className="text-[10px] text-slate-500">気づきメモの下に「ミス記録」として残ります</span>
              </div>
            </div>
          </div>
        )}

        {/* Instant 10-second Drill Quiz Modal Overlay */}
        <QuizModal
          isOpen={quizProblemId !== null}
          problem={quizProblem}
          onClose={() => setQuizProblemId(null)}
          onNextRandomProblem={handleNextRandomQuiz}
          onSaveMemo={handleSaveQuizMemo}
          onSaveMemoFile={handleSaveQuizMemoFile}
          onToggleWeak={handleToggleWeak}
          onToggleFavorite={handleToggleFavorite}
          onSetMasteryStatus={handleSetMasteryStatus}
          onCycleMasteryStatus={handleCycleMasteryStatus}
          onQuizSelfEval={stuckEventsHook.recordQuizResult}
          hasMultipleAvailable={currentQuizCandidates.length > 1}
          filterOptions={quizFilterOptions}
          candidatesCount={currentQuizCandidates.length}
          onOpenFilterConfig={() => {
            setCurrentQuizFilterForModal(quizFilterOptions);
            setIsQuizConfigModalOpen(true);
          }}
          onOpenImageLightbox={(data, title) => {
            setLightboxImage(data);
            setLightboxTitle(title);
          }}
          onOpenProblem={(problemId) => {
            setQuizProblemId(null);
            setActiveProblemId(problemId);
            setActiveTab('problems');
            scrollToProblem();
          }}
          onStartSingleExercise={handleStartSingleExercise}
        />

        {/* Fullscreen Handwritten Scratchpad (Handwritten Calculation Paper) */}
        {isScratchpadOpen && activeProblem && (
          <React.Suspense fallback={null}>
          <HandwrittenCanvasModal
            isOpen={isScratchpadOpen}
            onClose={() => setIsScratchpadOpen(false)}
            problemInfo={{
              university: activeProblem.university,
              field: activeProblem.field,
              text: extractEffectiveProblemText(activeProblem) || activeProblem.problemText || activeProblem.title,
              image: null,
              breakthroughPoint: extractEffectiveBreakthroughPoint(activeProblem),
              explanation: activeProblem.analysisResult,
            }}
            isScratchpad={true}
            hideSaveButton={true}
          />
          </React.Suspense>
        )}

        {/* Random Quiz Filter & Condition Modal */}
        <RandomQuizConfigModal
          isOpen={isQuizConfigModalOpen}
          onClose={() => setIsQuizConfigModalOpen(false)}
          problems={problems}
          tags={tags}
          folders={folders}
          initialFilter={currentQuizFilterForModal || quizFilterOptions}
          onStartQuizWithFilter={handleStartRandomQuizWithFilter}
        />

        {/* Fullscreen Problem Statement Modal */}
        <ProblemFullscreenModal
          isOpen={isFullscreenProblemOpen}
          onClose={() => setIsFullscreenProblemOpen(false)}
          problem={activeProblem}
          onChangeFigureAnnotations={handleUpdateProblemFigureAnnotations}
          onOpenLightbox={(imgData, title) => {
            setLightboxImage(imgData);
            setLightboxTitle(title);
          }}
        />

        {/* ミス記録を書く窓（演習・問題カード・詳細・ミス記録画面で共用） */}
        <StuckMemoDialog
          problem={
            stuckMemoTarget
              ? problems.find((p) => p.id === stuckMemoTarget.problemId) ?? null
              : null
          }
          source={stuckMemoTarget?.source ?? 'manual'}
          memos={
            stuckMemoTarget
              ? stuckMemosByProblem.get(stuckMemoTarget.problemId) ?? []
              : []
          }
          onSave={(text) => {
            if (stuckMemoTarget) {
              stuckMemosHook.addMemo(stuckMemoTarget.problemId, text, stuckMemoTarget.source);
            }
          }}
          onDeleteMemo={stuckMemosHook.deleteMemo}
          onClose={() => setStuckMemoTarget(null)}
        />

        {/* 「次にどうする？」窓（問題詳細・ミス記録画面・定石カード集・おすすめで共用。
            旧「復習に入れる」窓の後継） */}
        <NextActionDialog
          problem={
            ownReviewTarget
              ? problems.find((p) => p.id === ownReviewTarget.problemId) ?? null
              : null
          }
          inMemoBox={ownReviewTarget ? memoReservationProblemIds.has(ownReviewTarget.problemId) : false}
          inExamBox={ownReviewTarget ? examReservationProblemIds.has(ownReviewTarget.problemId) : false}
          inSingleBox={ownReviewTarget ? singleReservationProblemIds.has(ownReviewTarget.problemId) : false}
          onStartSingle={async () => {
            if (!ownReviewTarget) return;
            const ok = await handleStartSingleExercise(ownReviewTarget.problemId);
            if (ok) setOwnReviewTarget(null);
          }}
          onAddSingle={() => {
            if (ownReviewTarget) reservationsHook.addItem(ownReviewTarget.problemId, 'single');
            setOwnReviewTarget(null);
          }}
          onRemoveSingle={() => {
            if (ownReviewTarget) reservationsHook.deleteByProblem(ownReviewTarget.problemId, 'single');
          }}
          inReviewBox={ownReviewTarget ? ownReviewProblemIds.has(ownReviewTarget.problemId) : false}
          reviewReason={
            ownReviewTarget
              ? (ownReviewHook.doc?.items || []).find((it) => it.problemId === ownReviewTarget.problemId)
                  ?.reason ?? ''
              : ''
          }
          onAddMemo={() => {
            if (ownReviewTarget) reservationsHook.addItem(ownReviewTarget.problemId, 'memo');
            setOwnReviewTarget(null);
          }}
          onRemoveMemo={() => {
            if (ownReviewTarget) reservationsHook.deleteByProblem(ownReviewTarget.problemId, 'memo');
          }}
          onAddExam={() => {
            if (ownReviewTarget) reservationsHook.addItem(ownReviewTarget.problemId, 'exam');
            setOwnReviewTarget(null);
          }}
          onRemoveExam={() => {
            if (ownReviewTarget) reservationsHook.deleteByProblem(ownReviewTarget.problemId, 'exam');
          }}
          onAddReview={(reason) => {
            if (ownReviewTarget) ownReviewHook.addItem(ownReviewTarget.problemId, reason);
            setOwnReviewTarget(null);
          }}
          onRemoveReview={() => {
            if (!ownReviewTarget) return;
            const item = (ownReviewHook.doc?.items || []).find(
              (it) => it.problemId === ownReviewTarget.problemId
            );
            if (item) ownReviewHook.deleteItem(item.id);
          }}
          onWriteMistakeRecord={() => {
            if (ownReviewTarget) handleAddToReviewManual(ownReviewTarget.problemId);
            setOwnReviewTarget(null);
          }}
          onSetMasteryStatus={(status) => {
            if (ownReviewTarget) handleSetMasteryStatus(ownReviewTarget.problemId, status);
          }}
          onOpenProblem={() => {
            if (!ownReviewTarget) return;
            const problemId = ownReviewTarget.problemId;
            setOwnReviewTarget(null);
            setActiveProblemId(problemId);
            setActiveTab('problems');
            scrollToProblem();
          }}
          onClose={() => setOwnReviewTarget(null)}
        />

        {/* Fullscreen Lightbox Modal */}
        {lightboxImage && (
          <div 
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setLightboxImage(null)}
          >
            <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center">
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="absolute -top-10 right-0 text-white hover:text-slate-300 p-2 font-bold text-sm flex items-center gap-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
                <span>閉じる</span>
              </button>
              <img
                src={lightboxImage}
                alt={lightboxTitle}
                className="max-h-[85vh] max-w-full object-contain rounded-xl shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          </div>
        )}

        {/* Floating Problem Search Button (left side, mirrors the section/scroll buttons on the right) */}
        {activeTab === 'problems' && activeProblem && (
          <button
            type="button"
            id="floating-problem-search-btn"
            onClick={() => setIsProblemSearchOpen(true)}
            className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-4 sm:left-6 md:left-8 z-30 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-blue-600 hover:bg-blue-700 text-white border border-blue-400 shadow-md hover:shadow-lg flex flex-col items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer no-print animate-fadeIn"
            title="問題を検索する（大きい検索画面が開きます）"
            aria-label="問題を検索する"
          >
            <Search className="w-5 h-5 sm:w-6 sm:h-6" />
            <span className="text-[8px] font-black leading-none mt-0.5">検索</span>
          </button>
        )}

        {/* 同期ボタン（v157: ヘッダー右上から左下の浮きボタンへ移設。パネルは上向きに開く） */}
        <div className={`fixed left-4 sm:left-6 md:left-8 z-30 no-print ${activeTab === 'problems' && activeProblem ? 'bottom-[calc(10.75rem+env(safe-area-inset-bottom))] sm:bottom-[calc(11.25rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(6rem+env(safe-area-inset-bottom))]'}`}>
              {/* GitHub Gist Multi-Device Cloud Sync Indicator & Popover */}
          <SyncStatusBar
                token={gistSync.token}
                gistId={gistSync.gistId}
                username={gistSync.username}
                avatarUrl={gistSync.avatarUrl}
                syncStatus={gistSync.syncStatus}
                syncLogs={gistSync.syncLogs}
                lastSyncedAt={gistSync.lastSyncedAt}
                syncErrorMessage={gistSync.syncErrorMessage}
                autoSyncEnabled={gistSync.autoSyncEnabled}
                hasCloudUpdate={gistSync.hasCloudUpdate}
                hasUnsyncedChanges={gistSync.hasUnsyncedChanges}
                totalParts={gistSync.totalParts}
                cloudStats={gistSync.cloudStats}
                localStats={gistSync.localStats}
                onConnect={gistSync.handleConnect}
                onDisconnect={gistSync.handleDisconnect}
                syncBackend={gistSync.syncBackend}
                cfConnected={gistSync.cfConnected}
                onConnectCloudflare={gistSync.handleConnectCloudflare}
                onSetSyncBackend={gistSync.handleSetSyncBackend}
                onBackupToGist={gistSync.handleBackupToGist}
                onPushToCloud={gistSync.handlePushToCloud}
                onPullFromCloud={gistSync.handlePullFromCloud}
                onCheckCloudIntegrity={gistSync.handleCheckCloudIntegrity}
                onRepairCloudFiles={gistSync.handleRepairCloudFiles}
                onAutoDetectGist={gistSync.handleAutoDetectGist}
                localOnlyPhotoCount={localOnlyPhotoCount}
                onUploadLocalOnlyPhotos={handleUploadLocalOnlyPhotos}
                onToggleAutoSync={gistSync.handleToggleAutoSync}
                onClearLogs={gistSync.clearLogs}
            dropUp
            invisibleTrigger
            showHomeTrigger={activeTab === 'home'}
          />
        </div>

        {/* Floating Quick Scroll to Top (↑) & Bottom (↓) Buttons */}
        {((activeTab === 'problems' && activeProblem) || activeTab === 'principles' || activeTab === 'crossNotes' || activeTab === 'catalog' || activeTab === 'triggerCards' || activeTab === 'metaRules') && (
          <div 
            id="floating-scroll-controls"
            className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 sm:right-6 md:right-8 z-30 flex flex-col items-center gap-2.5 no-print animate-fadeIn"
          >
            {/* Scroll to Top Button（解説画面では付箋メモ浮きボタンに置き換え。v211〜） */}
            {!(activeTab === 'problems' && activeProblem) && (
            <button
              type="button"
              id="scroll-to-top-btn"
              onClick={handleScrollToTop}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 backdrop-blur-md text-slate-700 hover:text-blue-600 hover:bg-blue-50 border border-slate-200/90 hover:border-blue-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer group"
              title="ページの一番上に戻る (↑)"
              aria-label="ページの一番上に戻る"
            >
              <ChevronUp className="w-5 h-5 sm:w-6 sm:h-6 transition-transform group-hover:-translate-y-0.5" />
            </button>
            )}

            {/* Return to Previous Position Button in Meta Rules */}
            {activeTab === 'metaRules' && (
              <button
                type="button"
                id="floating-meta-rules-return-btn"
                onClick={() => {
                  const btn = document.getElementById('meta-rules-return-to-previous-btn') || document.getElementById('meta-rules-toolbar-return-btn');
                  if (btn) {
                    btn.click();
                  } else {
                    const lastId = sessionStorage.getItem('science_meta_last_problem_id') || localStorage.getItem('science_meta_last_problem_id');
                    if (lastId) {
                      const el = document.getElementById(`meta-rule-card-${lastId}`);
                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                  }
                }}
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-amber-700 hover:bg-amber-700 text-white border border-amber-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer group"
                title="前回表示していたところに戻る"
                aria-label="前回表示していたところに戻る"
              >
                <RotateCcw className="w-5 h-5 sm:w-6 sm:h-6 transition-transform group-hover:-rotate-45" />
              </button>
            )}

            {/* 元の場所へ戻る（v362）: 別の問題へ飛ぶ前の場所へワンタップで戻る */}
            {activeTab === 'problems' && activeProblem && returnPlace && (
              <button
                type="button"
                id="return-place-btn"
                data-testid="return-place-btn"
                onClick={handleReturnToPlace}
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 backdrop-blur-md text-slate-700 hover:text-blue-600 hover:bg-blue-50 border border-slate-200/90 hover:border-blue-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer"
                title={`元の場所に戻る（${
                  returnPlace.problemId
                    ? problems.find((pr) => pr.id === returnPlace.problemId)?.title || TAB_LABELS[returnPlace.tab] || '前の場所'
                    : TAB_LABELS[returnPlace.tab] || '前の場所'
                }）`}
                aria-label="元の場所に戻る"
              >
                <Undo2 className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
            )}

            {/* Section Jump Nav (problems tab only) */}
            {activeTab === 'problems' && activeProblem && <SectionJumpNav />}

            {/* Scroll to Bottom Button（解説画面では付箋メモ浮きボタンに置き換え。v211〜。
                問題一覧ではカード上限のため一番下へ飛ぶ先が仮置きになるので出さない。v286） */}
            {!(activeTab === 'problems' && activeProblem) && activeTab !== 'catalog' && (
            <button
              type="button"
              id="scroll-to-bottom-btn"
              onClick={handleScrollToBottom}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 backdrop-blur-md text-slate-700 hover:text-blue-600 hover:bg-blue-50 border border-slate-200/90 hover:border-blue-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer group"
              title="ページの一番下にジャンプ (↓)"
              aria-label="ページの一番下へジャンプ"
            >
              <ChevronDown className="w-5 h-5 sm:w-6 sm:h-6 transition-transform group-hover:translate-y-0.5" />
            </button>
            )}

            {/* 付箋メモ浮きボタン（v211〜、v220で一覧を開く用に）:
                上下スクロールボタンのあった右下に置く。押すと付箋メモ一覧が開く */}
            {activeTab === 'problems' && activeProblem && (
              <button
                type="button"
                id="side-memo-floating-btn"
                data-testid="side-memo-floating-btn"
                onClick={() => {
                  musePatrolHook.markInboxSeen('sideMemo');
                  // 今の表示位置に近い順で一覧を開く
                  const centerY = window.innerHeight / 2;
                  const docH = Math.max(document.documentElement.scrollHeight, 1);
                  const curFrac = (window.scrollY + centerY) / docH;
                  const ticks = Array.from(
                    document.querySelectorAll('[data-testid^="side-memo-tick-"]')
                  ) as HTMLElement[];
                  const order = ticks
                    .map((el) => ({
                      id: (el.getAttribute('data-testid') || '').replace('side-memo-tick-', ''),
                      dist: Math.abs((parseFloat((el.style.top || '').match(/[\d.]+/)?.[0] || '0') / 100) - curFrac),
                    }))
                    .filter((m) => m.id)
                    .sort((a, b) => a.dist - b.dist)
                    .map((m) => m.id);
                  // 文の横の印は v256 で廃止。今画面に見えている差し込みバーで判定する
                  const visible = Array.from(
                    document.querySelectorAll('[data-testid^="side-memo-inline-bar-"]')
                  )
                    .filter((el) => {
                      const r = (el as HTMLElement).getBoundingClientRect();
                      return r.bottom > 0 && r.top < window.innerHeight;
                    })
                    .map((el) => (el.getAttribute('data-testid') || '').replace('side-memo-inline-bar-', ''));
                  setSideMemoVisibleIds(visible);
                  setSideMemoDrawerOrder(order.length > 0 ? order : null);
                  setSideMemoFocusId(null);
                  setSideMemoOpen(true);
                }}
                className="relative w-11 h-11 sm:w-12 sm:h-12 rounded-full text-white border shadow-md hover:shadow-lg flex flex-col items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer bg-orange-600 hover:bg-orange-500 border-orange-400"
                title="付箋メモ一覧を開く"
                aria-label="付箋メモ一覧を開く"
              >
                <NotebookPen className="w-5 h-5 sm:w-6 sm:h-6" />
                <span className="text-[8px] font-black leading-none mt-0.5">付箋メモ</span>
                {sideMemoUnreadCount > 0 ? (
                  <span
                    className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center border border-white shadow-sm"
                    data-testid="side-memo-unread-badge"
                    aria-label={`未読の返信 ${sideMemoUnreadCount}件`}
                  >
                    {sideMemoUnreadCount}
                  </span>
                ) : sideMemoPendingCount > 0 ? (
                  <span
                    className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-white text-orange-700 text-[10px] font-black flex items-center justify-center border border-orange-300 shadow-sm"
                    data-testid="side-memo-badge"
                    aria-label={`助け依頼中 ${sideMemoPendingCount}件`}
                  >
                    {sideMemoPendingCount}
                  </span>
                ) : null}
              </button>
            )}
          </div>
        )}

        {/* 付箋メモ一覧（v211〜、問題内のメモ一覧） */}
        {activeProblem && (
          <SideMemoDrawer
            open={sideMemoOpen && activeTab === 'problems'}
            problemId={activeProblem.id}
            problemTitle={activeProblem.title}
            memos={activeSideMemos}
            repliesByMemoId={sideMemoRepliesByMemoId}
            focusMemoId={sideMemoFocusId}
            onClose={() => setSideMemoOpen(false)}
            onUpdateMemo={sideMemosHook.updateMemo}
            onRequestHelp={sideMemosHook.requestHelp}
            onAskExternal={handleAskExternalFromMemo}
            chatHistory={activeProblem.chatHistory || []}
            onOpenExternal={() => {
              setSideMemoOpen(false);
              setTimeout(() => {
                const chatSection = document.getElementById('external-ai-chat-section');
                if (chatSection) chatSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }, 120);
            }}
            onCancelHelp={sideMemosHook.cancelHelp}
            onDeleteMemo={sideMemosHook.removeMemo}
            onReselect={(id) => {
              setSideMemoOpen(false);
              setExpandedSideMemoId(null);
              setReselectSideMemoId(id);
            }}
            orderIds={sideMemoDrawerOrder}
            visibleIds={sideMemoVisibleIds}
            seenAt={musePatrolHook.doc?.inboxSeenAt?.sideMemo || ''}
            onJumpToPosition={(id) => {
              // メモがある文の位置へ実際に移動し、そこで差し込みを開く
              setSideMemoOpen(false);
              setExpandedSideMemoId(id);
              musePatrolHook.markInboxSeen('sideMemo');
              setSideMemoFocusRequest({ id, nonce: Date.now() });
            }}
          />
        )}

        {/* 付箋メモの差し込み表示（v220〜）: 段落直後の1行バー・印・ハイライト・目盛り。
            一覧が開いている間もバーは残し、印・目盛りだけ隠す */}
        {activeProblem && activeTab === 'problems' && (
          <SideMemoAnchors
            problemId={activeProblem.id}
            memos={activeSideMemos}
            repliesByMemoId={sideMemoRepliesByMemoId}
            seenAt={musePatrolHook.doc?.inboxSeenAt?.sideMemo || ''}
            expandedId={expandedSideMemoId}
            hideChrome={sideMemoOpen}
            onExpand={(id) => {
              setExpandedSideMemoId(id);
              if (id) musePatrolHook.markInboxSeen('sideMemo');
            }}
            onUpdateMemo={sideMemosHook.updateMemo}
            onRequestHelp={sideMemosHook.requestHelp}
            onAskExternal={handleAskExternalFromMemo}
            onCancelHelp={sideMemosHook.cancelHelp}
            onDeleteMemo={sideMemosHook.removeMemo}
            onReselect={(id) => {
              setExpandedSideMemoId(null);
              setReselectSideMemoId(id);
            }}
            focusRequest={sideMemoFocusRequest}
          />
        )}

        {/* 付箋メモの範囲を変更中（v213〜） */}
        {reselectSideMemoId && activeTab === 'problems' && (
          <div
            className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-teal-700 text-white pl-4 pr-2 py-2 rounded-2xl sm:rounded-full shadow-2xl text-xs font-black no-print max-w-[calc(100vw-16px)]"
            data-testid="side-memo-reselect-banner"
          >
            <span>新しい範囲を文字選択して「この範囲に変更」を押してください</span>
            <button
              type="button"
              onClick={() => setReselectSideMemoId(null)}
              className="min-h-[44px] px-3 py-1 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer active:scale-95"
              data-testid="side-memo-reselect-cancel"
            >
              やめる
            </button>
          </div>
        )}

          <HokudaiImportModal
            open={hokudaiImportOpen}
            problems={problems}
            proposals={agentInboxHook.inboxDoc?.proposals || []}
            onImport={handleHokudaiImport}
            onClose={() => setHokudaiImportOpen(false)}
          />
          <AgentProposalInbox
            open={agentProposalInboxOpen}
            proposals={agentInboxHook.inboxDoc?.proposals || []}
            onApprove={(id, rect) => void handleApproveAgentProposal(id, undefined, undefined, rect)}
            onOverwrite={(id) => void handleApproveAgentProposal(id, 'overwrite')}
            onApproveAsNew={(id) => void handleApproveAgentProposal(id, 'asNew')}
            onApproveMany={(ids) => void handleApproveAgentProposals(ids)}
            onReject={handleRejectAgentProposal}
            conflicts={syncConflicts}
            onRestoreConflict={(id) => void handleRestoreConflict(id)}
            onDiscardConflict={(id) => void handleDiscardConflict(id)}
            onClose={() => setAgentProposalInboxOpen(false)}
            noteProposalCount={countPendingProposalsNeedingJudgment(
              musePatrolHook.doc?.noteProposals,
              crossNotes
            )}
            onOpenNoteProposals={() => {
              setAgentProposalInboxOpen(false);
              setProposalInboxOpenSignal((n) => n + 1);
              handleTabChange('crossNotes');
            }}
          />
        {/* Data Management & Backup Modal */}
        {isDataManagementOpen && (
          <React.Suspense fallback={null}>
          <DataManagementModal
            isOpen={isDataManagementOpen}
            onClose={() => setIsDataManagementOpen(false)}
            onOpenPromptEditor={() => setIsAiPromptEditorOpen(true)}
            tabOrder={tabOrder}
            hiddenTabs={hiddenTabs}
            onTabOrderChange={handleTabOrderChange}
            onHiddenTabsChange={handleHiddenTabsChange}
            bottomBarTabs={bottomBarTabs}
            onBottomBarTabsChange={handleBottomBarTabsChange}
            problems={problems}
            tags={tags}
            folders={folders}
            crossNotes={crossNotes}
            triggerCards={triggerCards}
            solutionThemes={solutionThemes}
            subconsciousMemos={subconsciousMemosHook.memos}
            backupExtra={{
              correctionRecords,
              stuckEvents: stuckEventsHook.events,
              mistakeRecords: mistakeRecordsHook.records,
              selectedMistakes: selectedMistakesHook.records,
              sideMemos: sideMemosHook.records,
              mistakePatterns: mistakePatternsHook.doc,
              mistakeJudgments: mistakeJudgmentsHook.judgments,
              musePatrol: musePatrolHook.doc,
              stuckMemos: stuckMemosHook.doc,
              ownReview: ownReviewHook.doc,
              exerciseReservations: reservationsHook.doc,
              exerciseSessions,
              agentInbox: agentInboxHook.inboxDoc,
              agentTasks: agentInboxHook.tasksDoc,
              sources,
            }}
            onImportMerge={async (
              importedProblems,
              importedTags,
              importedCrossNotes,
              importedFolders,
              importedTriggerCards,
              importedSolutionThemes,
              importedSubconsciousMemos,
              importedExtra
            ) => {
              // データ取込み（統合）の適用前に現在状態を自動バックアップ。
              // 統合は既存データを消さないため、バックアップが取れなくても
              // 取り込みは進める（v376）。
              await capturePreOperationSnapshot('データ取込み前', { optional: true });
              // 取り込み直後は差分送信用のハッシュ記録を無効化（次回は全送信）
              clearStoredFileHashes();
              handleImportMerge(importedProblems, importedTags, importedCrossNotes, importedFolders);
              if (importedTriggerCards && importedTriggerCards.length > 0) {
                handleImportMergeTriggerCards(importedTriggerCards);
              }
              if (importedSolutionThemes && importedSolutionThemes.length > 0) {
                handleImportMergeSolutionThemes(importedSolutionThemes);
              }
              if (importedSubconsciousMemos && importedSubconsciousMemos.length > 0) {
                subconsciousMemosHook.importMergeMemos(importedSubconsciousMemos);
              }
              if (importedExtra) {
                applyBackupExtraCollections(importedExtra, 'merge');
              }
              return true;
            }}
            onImportOverwrite={async (
              importedProblems,
              importedTags,
              importedCrossNotes,
              importedFolders,
              importedTriggerCards,
              importedSolutionThemes,
              importedSubconsciousMemos,
              importedExtra
            ) => {
              // データ取込み（上書き）の適用前に現在状態を自動バックアップ
              const snapshotOk = await capturePreOperationSnapshot('データ取込み前');
              if (!snapshotOk) return false;
              // 上書きで消えるものに墓標を立て、他端末から復活しないようにする（v290）
              const currentData = autoBackupDataRef.current;
              if (currentData) {
                recordRestoreTombstones(currentData, {
                  problems: importedProblems,
                  crossNotes: importedCrossNotes,
                  solutionThemes: importedSolutionThemes,
                  triggerCards: importedTriggerCards,
                  subconsciousMemos: importedSubconsciousMemos,
                  correctionRecords: importedExtra?.correctionRecords,
                  mistakeRecords: importedExtra?.mistakeRecords,
                  selectedMistakes: importedExtra?.selectedMistakes,
                  sideMemos: importedExtra?.sideMemos,
                  folders: importedFolders,
                });
              }
              // 取り込み直後は差分送信用のハッシュ記録を無効化（次回は全送信）
              clearStoredFileHashes();
              handleImportOverwrite(importedProblems, importedTags, importedCrossNotes, importedFolders);
              if (importedTriggerCards) {
                handleImportOverwriteTriggerCards(importedTriggerCards);
              }
              if (importedSolutionThemes) {
                handleImportOverwriteSolutionThemes(importedSolutionThemes);
              }
              if (importedSubconsciousMemos) {
                subconsciousMemosHook.importOverwriteMemos(importedSubconsciousMemos);
              }
              if (importedExtra) {
                if (importedExtra.correctionRecords !== undefined) {
                  setCorrectionRecords(importedExtra.correctionRecords);
                }
                applyBackupExtraCollections(importedExtra, 'overwrite');
              }
              return true;
            }}
            onResetToDefault={async () => {
              // 初期化の適用前に現在状態を自動バックアップ（他の破壊的経路と同様）
              const snapshotOk = await capturePreOperationSnapshot('初期化前');
              if (!snapshotOk) return;
              // 初期化で中身が入れ替わるため、差分送信用の記録は無効化する
              clearStoredFileHashes();
              handleResetToDefault();
              handleResetTriggerCards();
              handleResetSolutionThemes();
              subconsciousMemosHook.resetToInitial();
            }}
            onCreateAutoBackup={async () => {
              const data = autoBackupDataRef.current;
              if (data) {
                await createAutoSnapshot('手動', data);
              }
            }}
            onRestoreAutoBackup={handleRestoreAutoBackup}
          />
          </React.Suspense>
        )}


        {/* 問題を放り込む箱（v296。閉じていても列の処理は続くため常時マウント） */}
        <ProblemIntakeModal
          isOpen={isProblemIntakeOpen}
          onClose={() => setIsProblemIntakeOpen(false)}
          problems={problems}
          folders={folders}
          tags={tags}
          sources={sources}
          onAddExplanationInboxItem={musePatrolHook.addExplanationInboxItem}
          onWaitingCountChange={setIntakeWaitingCount}
          onOpenManualCreate={() => {
            setIsProblemIntakeOpen(false);
            setMarkdownImportInitialMode('new');
            setIsMarkdownImportOpen(true);
          }}
        />

        {/* Markdown AI Explanation Import Modal */}
        <MarkdownExplanationImportModal
          isOpen={isMarkdownImportOpen}
          onClose={() => setIsMarkdownImportOpen(false)}
          activeProblem={activeProblem}
          problems={problems}
          folders={folders}
          tags={tags}
          sources={sources}
          initialMode={markdownImportInitialMode}
          onOpenSourceManagement={() => setIsSourceManagementOpen(true)}
          onOpenPromptEditor={() => setIsAiPromptEditorOpen(true)}
          onAddExplanationInboxItem={musePatrolHook.addExplanationInboxItem}
          onSaveExplanation={(problemId, updatedFields) => {
            handleUpdateActiveProblemExplanation(updatedFields, problemId);
            setActiveProblemId(problemId);
            setActiveTab('problems');
            scrollToProblem();
          }}
          onCreateNewProblem={async (newProblemData) => {
            // Markdown取込み（新規作成）の適用前に現在状態を自動バックアップ
            const snapshotOk = await capturePreOperationSnapshot('一括取込み前');
            if (!snapshotOk) return;
            const created = await handleAddProblem({
              title: newProblemData.title,
              university: newProblemData.university,
              field: newProblemData.field,
              problemText: newProblemData.problemText,
              problemFile: null,
              folderIds: newProblemData.folderIds,
              analysisResult: newProblemData.analysisResult,
              breakthroughPoint: newProblemData.breakthroughPoint,
              strategyAndBreakthrough: newProblemData.strategyAndBreakthrough,
              metaSolutionRule: newProblemData.metaSolutionRule,
            });
            if (created) {
              setActiveProblemId(created.id);
            }
            setActiveTab('problems');
            scrollToProblem();
          }}
          onPushToCloud={() => gistSync.handlePushToCloud()}
          onBatchCreateNewProblems={async (items) => {
            // Markdown一括取込みの適用前に現在状態を自動バックアップ
            const snapshotOk = await capturePreOperationSnapshot('一括取込み前');
            if (!snapshotOk) {
              return {
                successCount: 0,
                failedCount: items.length,
                errors: items.map((it) => ({
                  title: it.title,
                  reason: '自動バックアップに失敗したため、取り込みを中止しました',
                })),
              };
            }
            const res = await handleBatchAddProblems(items);
            setActiveTab('problems');
            scrollToProblem();
            return {
              successCount: res.successCount,
              failedCount: res.failedCount,
              errors: res.errors,
            };
          }}
          onBatchUpdateExistingProblems={async (items) => {
            // Markdown一括取込み（既存問題の解説更新）の適用前に現在状態を自動バックアップ
            const snapshotOk = await capturePreOperationSnapshot('一括書換前');
            if (!snapshotOk) {
              return {
                successCount: 0,
                failedCount: items.length,
                errors: items.map((it) => ({
                  title: it.title,
                  reason: '自動バックアップに失敗したため、更新を中止しました',
                })),
              };
            }
            let successCount = 0;
            let failedCount = 0;
            const errors: Array<{ title: string; reason: string }> = [];
            for (const it of items) {
              try {
                handleUpdateActiveProblemExplanation(
                  {
                    analysisResult: it.analysisResult,
                    breakthroughPoint: it.breakthroughPoint || '',
                    strategyAndBreakthrough: it.strategyAndBreakthrough || '',
                    metaSolutionRule: it.metaSolutionRule || '',
                  },
                  it.problemId
                );
                successCount++;
              } catch (err: any) {
                failedCount++;
                errors.push({ title: it.title, reason: err?.message || '更新失敗' });
              }
            }
            return { successCount, failedCount, errors };
          }}
        />

        {/* Custom AI Explanation Prompt Editor Modal */}
        <AiPromptEditorModal
          isOpen={isAiPromptEditorOpen}
          onClose={() => setIsAiPromptEditorOpen(false)}
          onTriggerGistSync={() => gistSyncRef.current?.triggerDebouncedAutoSync()}
        />

        {/* Source / University Master Management Modal */}
        <SourceManagementModal
          isOpen={isSourceManagementOpen}
          onClose={() => setIsSourceManagementOpen(false)}
          problems={problems}
          sources={sources}
          onUpdateSources={handleUpdateSources}
          onBatchRenameSource={handleBatchRenameSource}
          onFilterBySource={handleFilterBySource}
        />

        {/* Copy Notification Toast */}
        {copiedProblemText && (
          <div
            id="copy-problem-text-toast"
            className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 sm:left-auto sm:right-6 sm:translate-x-0 z-50 bg-slate-900/95 text-white px-4 py-2.5 rounded-xl shadow-xl border border-slate-700 text-xs font-bold flex items-center gap-2 pointer-events-none transition-all"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>問題文をクリップボードにコピーしました 📋</span>
          </div>
        )}

        {/* Gemini Markdown Download Notification Toast */}
        {downloadedGeminiFilename && (
          <div
            id="download-gemini-md-toast"
            className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 sm:left-auto sm:right-6 sm:translate-x-0 z-50 bg-slate-900/95 text-white px-4 py-2.5 rounded-xl shadow-xl border border-emerald-500/50 text-xs font-bold flex items-center gap-2 pointer-events-none transition-all animate-in fade-in slide-in-from-bottom-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Googleドライブ / Gemini検索用ファイル（{downloadedGeminiFilename}）を保存しました 🤖
            </span>
          </div>
        )}

        {/* 下タブバー＋その他シート（v147で BottomNav 部品に切り出し） */}
        <BottomNav
          activeTab={primaryTabFor(activeTab)}
          tabOrder={tabOrder}
          hiddenTabs={hiddenTabs}
          onTabChange={handleTabChange}
          onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
          onOpenExternalAiImport={() => {
            setMarkdownImportInitialMode('update');
            setIsMarkdownImportOpen(true);
          }}
          onOpenDataManagement={() => setIsDataManagementOpen(true)}
          bottomBarTabs={bottomBarTabs}
          candidateWaitingCount={agentProposalWaitingCount}
          onOpenSyncPanel={() => window.dispatchEvent(new Event('shisou:open-sync'))}
          syncSummary={{
            syncStatus: gistSync.syncStatus,
            hasCloudUpdate: gistSync.hasCloudUpdate,
            hasUnsyncedChanges: gistSync.hasUnsyncedChanges,
            syncBackend: gistSync.syncBackend,
            connected: gistSync.cfConnected || !!gistSync.token,
            problemsCount: gistSync.localStats.problemsCount,
          }}
        />

        {/* Diagnostics Monitor Panel (Freeze investigation logger) */}
        <DiagnosticsPanel open={isDiagnosticsOpen} onClose={() => setIsDiagnosticsOpen(false)} />

      </div>
    </ErrorBoundary>
    </NextActionDecisionContext.Provider>
  );
}
