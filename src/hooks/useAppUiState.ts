/** 画面の開閉と、画面間の「対象の受け渡し」状態を1か所に集めたフック（v150で App.tsx から切り出し。Issue #26 第3段-1）。
 * モーダルの開閉フラグ・初期モード、ダイアログやタブへ渡す対象（問題ID・記録・引用など）だけを持つ。
 * データ本体（問題・記録・ノート）や同期には触らない。状態の初期値と型は App.tsx 時代と完全に同一。 */
import { useState } from 'react';
import type { CorrectionRecord } from '../types';
import type { MemoExerciseFilterOptions } from '../lib/memoExerciseUtils';
import type { PendingSopReturn } from '../lib/sopReturn';
import type { StuckMemoSource } from '../lib/stuckMemos';
import type { CorrectionQuoteTarget } from '../components/SelectionQuoteToolbar';
import type { SingleExerciseLaunch } from '../components/SingleExerciseTab';

export function useAppUiState() {
  // タブをまたぐ受け渡し（初期フィルタ・初期検索）
  const [memoExerciseInitialFilter, setMemoExerciseInitialFilter] = useState<MemoExerciseFilterOptions | null>(null);
  const [catalogInitialSearch, setCatalogInitialSearch] = useState<string | null>(null);

  // パネル・オーバーレイの開閉
  const [isScratchpadOpen, setIsScratchpadOpen] = useState(false);
  const [isFullscreenProblemOpen, setIsFullscreenProblemOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isProblemSearchOpen, setIsProblemSearchOpen] = useState(false);

  // モーダルの開閉と初期モード
  const [isDataManagementOpen, setIsDataManagementOpen] = useState(false);
  const [isMarkdownImportOpen, setIsMarkdownImportOpen] = useState(false);
  const [markdownImportInitialMode, setMarkdownImportInitialMode] = useState<'update' | 'new'>('update');
  const [isSourceManagementOpen, setIsSourceManagementOpen] = useState(false);
  const [isAiPromptEditorOpen, setIsAiPromptEditorOpen] = useState(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);

  // ライトボックス（画像の拡大表示）
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [lightboxTitle, setLightboxTitle] = useState<string>('');

  // SOP 貼り戻し
  const [pendingSop, setPendingSop] = useState<PendingSopReturn | null>(null);
  const [sopPasteOpen, setSopPasteOpen] = useState(false);

  // 選択式ミス記録の作成ドラフト（引用ツールバーの「ミス記録にする」→コメント入力）
  const [mistakeQuoteDraft, setMistakeQuoteDraft] = useState<{
    problemId: string;
    quoteText: string;
    sectionTitle: string | null;
    sectionIndex: number;
    comment: string;
  } | null>(null);

  // 自分の復習リストの対象
  const [ownReviewTarget, setOwnReviewTarget] = useState<{ problemId: string } | null>(null);

  // ミス記録を書く窓（全入口で共用する1つのダイアログ）
  const [stuckMemoTarget, setStuckMemoTarget] = useState<{
    problemId: string;
    source: StuckMemoSource;
  } | null>(null);

  // 保管庫タブ（添削履歴の置き場所）: フォーカス指定と取り込み直し
  const [vaultFocus, setVaultFocus] = useState<{
    recordId: string;
    problemId?: string;
    nonce: number;
  } | null>(null);
  const [vaultReimportRecord, setVaultReimportRecord] = useState<CorrectionRecord | null>(null);

  // 添削本文・書き起こしからの範囲選択→引用（保管庫の質問欄へ渡す）
  const [museQuoteTarget, setMuseQuoteTarget] = useState<{
    targetType: 'entry' | 'comment' | 'problemNote';
    targetId: string;
    quote: string;
    nonce: number;
  } | null>(null);
  const [correctionQuoteTarget, setCorrectionQuoteTarget] = useState<
    (CorrectionQuoteTarget & { quote: string; nonce: number }) | null
  >(null);

  // 本番保管庫タブ（本番セットの採点履歴）: フォーカス指定と取り込み直し（保管庫と同仕様・別タブ）
  const [examVaultFocus, setExamVaultFocus] = useState<{
    recordId: string;
    problemId?: string;
    nonce: number;
  } | null>(null);
  const [examVaultReimportRecord, setExamVaultReimportRecord] = useState<CorrectionRecord | null>(null);

  // 単問演習への直接ジャンプ受け渡しと、単問の記録のフォーカス・取り込み直し
  const [singleExerciseLaunch, setSingleExerciseLaunch] = useState<SingleExerciseLaunch | null>(null);
  const [singleVaultFocus, setSingleVaultFocus] = useState<{
    recordId: string;
    problemId?: string;
    nonce: number;
  } | null>(null);
  const [singleVaultReimportRecord, setSingleVaultReimportRecord] = useState<CorrectionRecord | null>(null);

  return {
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
  };
}
