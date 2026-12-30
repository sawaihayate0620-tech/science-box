/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue, memo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  Plus, 
  Search, 
  BookOpen, 
  Sparkles, 
  Trash2, 
  Camera, 
  ExternalLink, 
  X, 
  Link2, 
  Tag, 
  Edit3, 
  Columns, 
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Maximize2,
  FileText,
  Pin,
  Bookmark,
  Layers,
  CheckSquare,
  AlertTriangle,
  Lightbulb,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  RotateCcw,
  Folder
, ClipboardPaste,
  Pencil,
} from 'lucide-react';
import { 
  CrossProblemNote, 
  MathProblem, 
  ProblemFolder, 
  FilePayload, 
  CrossNoteTheme, 
  HeuristicRuleCard,
  CreateHeuristicCardInput,
  UpdateHeuristicRuleCardInput
} from '../types';
import { RenderMarkdown } from '../lib/math';
import { setTabBusy } from '../lib/tabBusy';
import {
  recordLocalDeletedHeuristicCardId,
  recordRemovedRelatedLink,
  recordAddedRelatedLink,
  recordRemovedCardPlacement,
  recordAddedCardPlacement,
  recordLocalDeletedChatMessage,
  recordLocalDeletedChatMessages,
} from '../lib/deletedIds';
import { compressAndResizeImage } from '../lib/imageUtils';
import { parseProblemFields } from '../lib/tagUtils';
import { groupNotesByFieldGroup, resolveNoteFieldGroup, type NoteFieldGroup } from '../lib/noteFieldGroups';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { 
  loadCrossNoteFields, 
  saveCrossNoteFields,
  addCardToCrossNote,
  updateCardInCrossNote,
  deleteCardFromCrossNote
} from '../lib/crossNoteStorage';
import { restoreBulletToNoteContent } from '../lib/markdownBulletParser';
import { ProblemPickerModal } from './ProblemPickerModal';
import { CrossNoteChatSection } from './CrossNoteChatSection';
import { SearchInputBar } from './SearchInputBar';
import { NoteProblemRecommendations } from './NoteProblemRecommendations';
import { LinkedCheatSheetsSection } from './LinkedCheatSheetsSection';
import { CrossNoteEditor } from './CrossNoteEditor';
import { BulletToCardModal } from './BulletToCardModal';
import { HeuristicCardItem } from './HeuristicCardItem';
import { HeuristicCardDetailModal } from './HeuristicCardDetailModal';
import { HeuristicCardFormModal } from './HeuristicCardFormModal';
import { CardSplitModal } from './CardSplitModal';
import { CardMergeModal } from './CardMergeModal';
import { ThemeManageModal } from './ThemeManageModal';
import { FieldManageModal } from './FieldManageModal';
import NoteProposalInbox from './NoteProposalInbox';
import NoteQuickEdit from './NoteQuickEdit';
import DirectWriteToggle from './DirectWriteToggle';
import NoteBodyAnnotations from './NoteBodyAnnotations';
import NoteWholeComments from './NoteWholeComments';
import NoteCommentResponses from './NoteCommentResponses';
import NotesTabSwitcher from './NotesTabSwitcher';
import { openNoteCommentCount } from '../lib/noteAnnotations';
import type { MuseNoteProposal } from '../lib/musePatrol';

interface CrossNoteTabProps {
  notes: CrossProblemNote[];
  problems: MathProblem[];
  folders?: ProblemFolder[];
  activeNoteId: string | null;
  onSelectNote: (id: string | null) => void;
  onSaveNote: (note: CrossProblemNote) => void;
  onDeleteNote: (id: string) => void;
  onCreateNewNote: (prefilledProblemId?: string) => void;
  onOpenSopPaste?: () => void;
  onMoveNoteToFreeInsight?: (note: CrossProblemNote) => void;
  onOpenProblem: (problemId: string) => void;
  /** 「次にどうする？」窓を開く（おすすめ問題の行用 v204〜。紐づいた問題・カードの問題も v347〜） */
  onNextAction: (problemId: string) => void;
  /** マイルールタブへ移動する（任意。v205〜） */
  onGoToMyRules?: () => void;
  /** 予約ボックス／復習ボックスのどれかに登録済みの問題ID（おすすめ行の印用） */
  nextActionRegisteredIds?: Set<string>;
  onOpenLightbox: (imageUrl: string, title: string) => void;
  tags?: string[];
  onAddCardToNote?: (noteId: string, cardInput: CreateHeuristicCardInput) => Promise<any>;
  onUpdateCardInNote?: (noteId: string, cardId: string, updates: UpdateHeuristicRuleCardInput) => Promise<any>;
  onDeleteCardFromNote?: (noteId: string, cardId: string) => Promise<any>;
  onAddCrossNoteExchange?: (
    noteId: string,
    question: string,
    aiResponse: string,
    aiModelName?: string,
    attachedFile?: any,
    questionType?: any
  ) => void;
  onDeleteCrossNoteMessage?: (noteId: string, messageId: string) => void;
  onEditCrossNoteMessage?: (noteId: string, messageId: string, newText: string) => void;
  onClearCrossNoteHistory?: (noteId: string) => void;
  onMigrateToSolutionDict?: (note: CrossProblemNote, action: 'copy' | 'move') => void;
  /** ノート提案（v197〜。巡回ドキュメントの noteProposals） */
  noteProposals?: MuseNoteProposal[];
  /** ホーム「対応待ち」から提案受信箱を開く合図（v365） */
  proposalInboxOpenSignal?: number;
  onApplyProposalNotes?: (
    updates: CrossProblemNote[],
    creations: {
      title: string;
      content: string;
      relatedProblemIds?: string[];
      bulletGroupLinks?: CrossProblemNote['bulletGroupLinks'];
      recentProposalChanges?: CrossProblemNote['recentProposalChanges'];
    }[]
  ) => Promise<{ createdIds: string[]; saved: boolean }>;
  /** 複数ノートをまとめて1回で保存する（v348〜） */
  onSaveNotesBatch?: (updates: CrossProblemNote[]) => Promise<boolean>;
  onSetNoteProposalStatus?: (
    proposalId: string,
    status: 'applied' | 'rejected',
    extra?: { appliedLines?: string[]; appliedNoteId?: string }
  ) => void;
  /** ノート提案の一括取り込み前に操作前スナップショットを取る（v234〜） */
  onBeforeBulkNoteProposalApply?: () => Promise<boolean>;
}

export const CROSSNOTE_SEARCH_STORAGE_KEY = 'science_crossnote_search';
export const CROSSNOTE_PINNED_STORAGE_KEY = 'science_crossnote_pinned_ids';
export const CROSSNOTE_DISPLAY_MODE_STORAGE_KEY = 'science_crossnote_display_mode';
export const CROSSNOTE_SIDEBAR_COLLAPSED_KEY = 'science_crossnote_sidebar_collapsed';

/**
 * 型メモカード（箇条書きカード化 / HeuristicRuleCard）のUI表示フラグ。
 * 2026-11-12: ユーザー判断でカードUIを一時停止（「邪魔な感じ」のため）。
 * カードのデータ自体はノート内に保持され続け、同期にも載る。消しているのはUIだけ。
 * 復活させる場合は true に戻す。
 */
const SHOW_RULE_CARDS = false;

export default memo(function CrossNoteTab({
  notes,
  problems,
  folders = [],
  activeNoteId,
  onSelectNote,
  onSaveNote,
  onDeleteNote,
  onCreateNewNote,
  onOpenSopPaste,
  onMoveNoteToFreeInsight,
  onOpenProblem,
  onNextAction,
  onGoToMyRules,
  nextActionRegisteredIds,
  onOpenLightbox,
  tags = [],
  onAddCardToNote,
  onUpdateCardInNote,
  onDeleteCardFromNote,
  onAddCrossNoteExchange,
  onDeleteCrossNoteMessage,
  onEditCrossNoteMessage,
  onClearCrossNoteHistory,
  onMigrateToSolutionDict,
  noteProposals = [],
  proposalInboxOpenSignal = 0,
  onApplyProposalNotes,
  onSaveNotesBatch,
  onSetNoteProposalStatus,
  onBeforeBulkNoteProposalApply,
}: CrossNoteTabProps) {
  // Migration state to convert Cross Note to Solution Theme
  const [migratingNote, setMigratingNote] = useState<CrossProblemNote | null>(null);

  // Search query state (Executed only on Search Button or Enter)
  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return sessionStorage.getItem(CROSSNOTE_SEARCH_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Pinned note IDs: derived from the synced note data (note.isPinned).
  // Pins live in the Gist-synced data so they survive device changes and
  // feed the マイルール tab. (Historically they were localStorage-only.)
  const pinnedIds = useMemo(
    () => notes.filter((n) => n.isPinned).map((n) => n.id),
    [notes]
  );

  // Notes displayed inside 型メモ: pinning is a MOVE to マイルール,
  // so pinned notes are hidden from every list/count/selection in this tab.
  // (The pin migration and handleTogglePin below still use the full
  // `notes` prop so they can see and move every note.)
  const visibleNotes = useMemo(
    () => notes.filter((n) => !n.isPinned),
    [notes]
  );

  // One-time migration: fold legacy localStorage pins into the note data,
  // then remove the key so it never runs again. Never touches the key
  // before notes are loaded (notes.length === 0 guard).
  const pinMigrationDoneRef = useRef(false);
  useEffect(() => {
    if (pinMigrationDoneRef.current) return;
    if (notes.length === 0) return;
    pinMigrationDoneRef.current = true;
    let stored: string[] = [];
    try {
      const raw = localStorage.getItem(CROSSNOTE_PINNED_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        stored = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      try {
        localStorage.removeItem(CROSSNOTE_PINNED_STORAGE_KEY);
      } catch (_) {}
      return;
    }
    const now = new Date().toISOString();
    const pinnedUpdates = notes
      .filter((note) => stored.includes(note.id) && note.isPinned !== true)
      .map((note) => ({ ...note, isPinned: true, updatedAt: now }));
    if (pinnedUpdates.length > 0) {
      if (onSaveNotesBatch) void onSaveNotesBatch(pinnedUpdates);
      else pinnedUpdates.forEach((note) => onSaveNote(note));
    }
    try {
      localStorage.removeItem(CROSSNOTE_PINNED_STORAGE_KEY);
    } catch (_) {}
  }, [notes, onSaveNote, onSaveNotesBatch]);

  // Display mode: 'catalog' (All notes grid catalog) vs 'focus' (2-pane unit focused view)
  const [displayMode, setDisplayMode] = useState<'catalog' | 'focus'>(() => {
    try {
      const saved = sessionStorage.getItem(CROSSNOTE_DISPLAY_MODE_STORAGE_KEY);
      if (saved === 'focus' || saved === 'catalog') return saved;
    } catch {
      // fallback
    }
    return 'catalog';
  });

  // 開いている分野フォルダ（v207〜。null = フォルダ一覧）。
  // ノート詳細から一覧へ戻っても入っていたフォルダに戻れるよう、
  // コンポーネント state で保持する（リロード後はフォルダ一覧から）。
  const [openFieldGroup, setOpenFieldGroup] = useState<NoteFieldGroup | null>(null);

  // 複数選択モード（一括で大分類を変更するため、カタログ一覧専用）
  const [isNoteSelectMode, setIsNoteSelectMode] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [isBulkFieldModalOpen, setIsBulkFieldModalOpen] = useState(false);
  const [bulkField, setBulkField] = useState<string>('');
  const [bulkResultMessage, setBulkResultMessage] = useState<string | null>(null);
  // 書き込み許可の一括付与（v205〜。複数選択モード専用）
  const [isBulkPermModalOpen, setIsBulkPermModalOpen] = useState(false);
  const [bulkPermValue, setBulkPermValue] = useState<boolean>(true);

  useEffect(() => {
    if (!bulkResultMessage) return;
    const timer = setTimeout(() => setBulkResultMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [bulkResultMessage]);

  const handleExitNoteSelectMode = useCallback(() => {
    setIsNoteSelectMode(false);
    setSelectedNoteIds(new Set());
    setIsBulkFieldModalOpen(false);
  }, []);

  // フォルダの出入りでは複数選択の状態をクリアする
  const handleEnterFieldFolder = useCallback((group: NoteFieldGroup) => {
    handleExitNoteSelectMode();
    setOpenFieldGroup(group);
  }, [handleExitNoteSelectMode]);

  const handleLeaveFieldFolder = useCallback(() => {
    handleExitNoteSelectMode();
    setOpenFieldGroup(null);
  }, [handleExitNoteSelectMode]);

  const handleToggleNoteSelection = useCallback((noteId: string) => {
    setSelectedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) {
        next.delete(noteId);
      } else {
        next.add(noteId);
      }
      return next;
    });
  }, []);

  const selectedNotesForBulk = useMemo(
    () => visibleNotes.filter((n) => selectedNoteIds.has(n.id)),
    [visibleNotes, selectedNoteIds]
  );

  const handleOpenBulkFieldModal = useCallback(() => {
    setBulkField('');
    setIsBulkFieldModalOpen(true);
  }, []);

  // 大分類の一括適用（保存は既存の onSaveNote 経路のみを使う。
  // 分類タグの一括変更は v317 で廃止し、タグのデータ自体は触らない）
  const handleApplyBulkFields = useCallback(async () => {
    const targets = selectedNotesForBulk;
    if (targets.length === 0) return;
    const ok = await confirmDialog({
      message: `${targets.length}件のノートに適用しますか？（一括変更は元に戻せません）`,
      confirmText: '適用する',
    });
    if (!ok) return;

    const now = new Date().toISOString();
    let changedCount = 0;

    const fieldUpdates = targets
      .filter((note) => bulkField !== '' && bulkField !== (note.field || ''))
      .map((note) => ({ ...note, field: bulkField, updatedAt: now }));
    changedCount = fieldUpdates.length;
    if (fieldUpdates.length > 0) {
      if (onSaveNotesBatch) void onSaveNotesBatch(fieldUpdates);
      else fieldUpdates.forEach((note) => onSaveNote(note));
    }

    setIsBulkFieldModalOpen(false);
    handleExitNoteSelectMode();
    setBulkResultMessage(
      changedCount === 0 ? '変更はありませんでした' : `${changedCount}件のノートを変更しました`
    );
  }, [selectedNotesForBulk, bulkField, onSaveNote, onSaveNotesBatch, handleExitNoteSelectMode]);

  // 書き込み許可の一括適用（v205〜。directWriteAllowed だけを書き換え、他の項目は保持する）
  const handleApplyBulkPermission = useCallback(async () => {
    const targets = selectedNotesForBulk;
    if (targets.length === 0) return;
    const ok = await confirmDialog({
      message: `${targets.length}件のノートの書き込み許可を${bulkPermValue ? '付けます' : '外します'}か？`,
      confirmText: '適用する',
    });
    if (!ok) return;
    const now = new Date().toISOString();
    let changedCount = 0;
    const permUpdates = targets
      .filter((note) => (note.directWriteAllowed === true) !== bulkPermValue)
      .map((note) => ({ ...note, directWriteAllowed: bulkPermValue, updatedAt: now }));
    changedCount = permUpdates.length;
    if (permUpdates.length > 0) {
      if (onSaveNotesBatch) void onSaveNotesBatch(permUpdates);
      else permUpdates.forEach((note) => onSaveNote(note));
    }
    setIsBulkPermModalOpen(false);
    handleExitNoteSelectMode();
    setBulkResultMessage(
      changedCount === 0
        ? '変更はありませんでした'
        : `${changedCount}件のノートの書き込み許可を${bulkPermValue ? '付けました' : '外しました'}`
    );
  }, [selectedNotesForBulk, bulkPermValue, onSaveNote, onSaveNotesBatch, handleExitNoteSelectMode]);

  // ノート一覧ドロワーの開閉（v153: 常時表示の左列をやめ、右端のボタンで開く画面にした）
  const [isListOpen, setIsListOpen] = useState(false);
  // 一覧ドロワーのフォルダ絞り込み（v322〜。'all' = すべて）
  const [drawerFieldGroup, setDrawerFieldGroup] = useState<NoteFieldGroup | 'all'>('all');
  const handleOpenList = useCallback(() => setIsListOpen(true), []);
  const handleCloseList = useCallback(() => setIsListOpen(false), []);

  // Editing state: defaults to false (Reader View), true when explicitly editing or creating new
  const [isEditing, setIsEditing] = useState(false);

  // 本文だけのその場クイック編集（v197〜。浮き「✎ 編集」から開く）
  const [isQuickEditing, setIsQuickEditing] = useState(false);
  useEffect(() => {
    setIsQuickEditing(false);
  }, [activeNoteId]);

  // ノート編集中かどうかを App へ申告する（タブ切り替え時にスクロールを
  // 先頭へ戻さず、離れた位置へ復帰させるための例外判定）
  useEffect(() => {
    setTabBusy('crossNotes', isEditing);
    return () => setTabBusy('crossNotes', false);
  }, [isEditing]);

  // Accordion toggle states for Reading & Editing views (defaults to false to prevent mobile freeze with 16+ problems)
  const [isProblemsOpen, setIsProblemsOpen] = useState(false);

  // Track expanded problem statements in related problems cards
  const [expandedProblemIds, setExpandedProblemIds] = useState<Record<string, boolean>>({});

  const toggleExpandProblem = useCallback((probId: string) => {
    setExpandedProblemIds((prev) => ({
      ...prev,
      [probId]: !prev[probId],
    }));
  }, []);

  // Mobile navigation state
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');

  // Problem Picker Modal state
  const [isProblemPickerOpen, setIsProblemPickerOpen] = useState(false);

  // Active note lookup (visible notes only: a pinned note has moved to
  // マイルール and must never render in this tab's detail pane)
  const activeNote = useMemo(() => {
    return visibleNotes.find((n) => n.id === activeNoteId) || null;
  }, [visibleNotes, activeNoteId]);

  // 4-Tier Hierarchy: 分野 (Field) state & modal
  const [customFields, setCustomFields] = useState<string[]>(() => loadCrossNoteFields());
  const [isFieldModalOpen, setIsFieldModalOpen] = useState(false);

  // Card filter states within active summary note
  const [cardSearchQuery, setCardSearchQuery] = useState('');
  const [cardThemeFilter, setCardThemeFilter] = useState<string>('all'); // 'all' | 'unclassified' | themeId
  const [cardProblemFilter, setCardProblemFilter] = useState<'all' | 'has' | 'none'>('all');

  // Heuristic Cards & Themes Management State
  const [isCardFormModalOpen, setIsCardFormModalOpen] = useState(false);
  const [cardForEditing, setCardForEditing] = useState<HeuristicRuleCard | null>(null);
  const [isBulletModalOpen, setIsBulletModalOpen] = useState(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [activeCardForDetail, setActiveCardForDetail] = useState<HeuristicRuleCard | null>(null);
  const [splitModalCard, setSplitModalCard] = useState<HeuristicRuleCard | null>(null);
  const [cardsToMerge, setCardsToMerge] = useState<HeuristicRuleCard[] | null>(null);
  const [selectedCardIdsForMerge, setSelectedCardIdsForMerge] = useState<string[]>([]);
  const [collapsedThemes, setCollapsedThemes] = useState<Record<string, boolean>>({});
  const [isUnclassifiedOpen, setIsUnclassifiedOpen] = useState(true);
  const [isOriginalNoteOpen, setIsOriginalNoteOpen] = useState(true);

  // ノート内検索（長いノートで、読みたい箇条書きへ直接ジャンプする）
  const noteBodyRef = useRef<HTMLDivElement>(null);
  const [noteFindQuery, setNoteFindQuery] = useState('');
  const [noteFindCount, setNoteFindCount] = useState(0);
  const [noteFindCurrent, setNoteFindCurrent] = useState(0);
  const noteFindMatchesRef = useRef<HTMLElement[]>([]);
  const noteFindFlashRef = useRef<{ el: HTMLElement; bg: string; shadow: string; radius: string } | null>(null);
  const noteFindTimerRef = useRef<NodeJS.Timeout | null>(null);

  const clearNoteFindFlash = useCallback(() => {
    const f = noteFindFlashRef.current;
    if (f) {
      f.el.style.backgroundColor = f.bg;
      f.el.style.boxShadow = f.shadow;
      f.el.style.borderRadius = f.radius;
      noteFindFlashRef.current = null;
    }
  }, []);

  const jumpToNoteFindMatch = useCallback(
    (index: number) => {
      const matches = noteFindMatchesRef.current;
      if (matches.length === 0) return;
      const idx = ((index % matches.length) + matches.length) % matches.length;
      const el = matches[idx];
      clearNoteFindFlash();
      noteFindFlashRef.current = {
        el,
        bg: el.style.backgroundColor,
        shadow: el.style.boxShadow,
        radius: el.style.borderRadius,
      };
      el.style.backgroundColor = 'rgba(253, 224, 71, 0.45)';
      el.style.boxShadow = '0 0 0 2px rgba(245, 158, 11, 0.55)';
      el.style.borderRadius = '6px';
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setNoteFindCurrent(idx);
    },
    [clearNoteFindFlash]
  );

  const runNoteFind = useCallback(
    (query: string) => {
      const q = query.trim().replace(/\s+/g, '');
      clearNoteFindFlash();
      if (!q || !noteBodyRef.current) {
        noteFindMatchesRef.current = [];
        setNoteFindCount(0);
        setNoteFindCurrent(0);
        return;
      }
      const els = Array.from(noteBodyRef.current.querySelectorAll<HTMLElement>('li, p')).filter((el) =>
        (el.textContent || '').replace(/\s+/g, '').includes(q)
      );
      noteFindMatchesRef.current = els;
      setNoteFindCount(els.length);
      if (els.length > 0) {
        jumpToNoteFindMatch(0);
      } else {
        setNoteFindCurrent(0);
      }
    },
    [clearNoteFindFlash, jumpToNoteFindMatch]
  );

  const handleNoteFindChange = (value: string) => {
    setNoteFindQuery(value);
    if (!isOriginalNoteOpen) setIsOriginalNoteOpen(true);
    if (noteFindTimerRef.current) clearTimeout(noteFindTimerRef.current);
    noteFindTimerRef.current = setTimeout(() => runNoteFind(value), 280);
  };

  // ノートを切り替えたらノート内検索をリセット
  useEffect(() => {
    setNoteFindQuery('');
    setNoteFindCount(0);
    setNoteFindCurrent(0);
    noteFindMatchesRef.current = [];
    clearNoteFindFlash();
  }, [activeNote?.id, clearNoteFindFlash]);

  // 存在するテーマIDの集合（未分類の判定用: themeIdがnull/undefined、または参照先テーマが存在しないカードを全て未分類として判定）
  const existingThemeIdSet = useMemo(() => {
    return new Set((activeNote?.themes || []).map((t) => t.id));
  }, [activeNote?.themes]);

  // 未分類カード数（テーマ未設定または参照先テーマが存在しない全カード）
  const unclassifiedCount = useMemo(() => {
    return (activeNote?.cards || []).filter(
      (c) => !c.themeId || !existingThemeIdSet.has(c.themeId)
    ).length;
  }, [activeNote?.cards, existingThemeIdSet]);

  // すべて展開・すべて折りたたみの判定
  const areAllSectionsCollapsed = useMemo(() => {
    const themes = activeNote?.themes || [];
    const allThemesCollapsed = themes.length === 0 || themes.every((t) => !!collapsedThemes[t.id]);
    const isUnclassifiedClosed = unclassifiedCount === 0 || !isUnclassifiedOpen;
    return allThemesCollapsed && isUnclassifiedClosed;
  }, [activeNote?.themes, collapsedThemes, unclassifiedCount, isUnclassifiedOpen]);

  // すべて展開・すべて折りたたみの切り替えハンドラ
  const handleToggleAllSections = useCallback(() => {
    if (areAllSectionsCollapsed) {
      setCollapsedThemes({});
      setIsUnclassifiedOpen(true);
    } else {
      const nextCollapsed: Record<string, boolean> = {};
      (activeNote?.themes || []).forEach((t) => {
        nextCollapsed[t.id] = true;
      });
      setCollapsedThemes(nextCollapsed);
      setIsUnclassifiedOpen(false);
    }
  }, [areAllSectionsCollapsed, activeNote?.themes]);

  const toggleThemeCollapse = useCallback((themeId: string) => {
    setCollapsedThemes((prev) => ({
      ...prev,
      [themeId]: !prev[themeId],
    }));
  }, []);

  // 分野（大分類）の保存・更新ハンドラ
  const handleSaveFields = useCallback((
    updatedFields: string[], 
    renames?: Record<string, string>, 
    deletedReassignments?: Record<string, string>
  ) => {
    saveCrossNoteFields(updatedFields);
    setCustomFields(updatedFields);

    if ((renames && Object.keys(renames).length > 0) || (deletedReassignments && Object.keys(deletedReassignments).length > 0)) {
      notes.forEach((note) => {
        let updatedField = note.field;
        let needsSave = false;
        if (renames && note.field && renames[note.field]) {
          updatedField = renames[note.field];
          needsSave = true;
        }
        if (deletedReassignments && note.field && deletedReassignments[note.field]) {
          updatedField = deletedReassignments[note.field];
          needsSave = true;
        }
        if (needsSave) {
          onSaveNote({ ...note, field: updatedField, updatedAt: new Date().toISOString() });
        }
      });
    }
  }, [notes, onSaveNote]);

  // 箇条書きからカード化の確定（新規テーマ作成にも対応）
  const handleConfirmBulletCards = useCallback((
    newCards: HeuristicRuleCard[], 
    updatedNote: CrossProblemNote,
    newThemes?: CrossNoteTheme[]
  ) => {
    let noteToSave = updatedNote;
    if (newThemes && newThemes.length > 0) {
      const existingThemes = updatedNote.themes || [];
      const mergedThemes = [...existingThemes];
      newThemes.forEach((nt) => {
        if (!mergedThemes.some((t) => t.id === nt.id || t.name === nt.name)) {
          mergedThemes.push(nt);
        }
      });
      noteToSave = { ...noteToSave, themes: mergedThemes };
    }
    onSaveNote(noteToSave);
    setIsBulletModalOpen(false);
  }, [onSaveNote]);

  // カード化の取り消し・元ノート本文への復元
  const handleUndoCard = useCallback((card: HeuristicRuleCard) => {
    const targetNote = notes.find((n) => n.id === card.noteId) || activeNote;
    if (!targetNote) return;

    const originalBullet = card.originalBulletRawText || `・${card.content}`;
    const restoredContent = restoreBulletToNoteContent(targetNote.content, originalBullet, card.originalBulletIndex);
    // カード化の取り消しも削除として墓標に残す（他端末から復活しない。v290）
    recordLocalDeletedHeuristicCardId(card.id);
    const remainingCards = (targetNote.cards || []).filter((c) => c.id !== card.id);
    const remainingHashes = (targetNote.convertedBulletHashes || []).filter((h) => h !== card.sourceBulletHash);

    const updatedNote: CrossProblemNote = {
      ...targetNote,
      content: restoredContent,
      cards: remainingCards,
      convertedBulletHashes: remainingHashes,
      updatedAt: new Date().toISOString(),
    };

    onSaveNote(updatedNote);
    if (activeCardForDetail?.id === card.id) {
      setActiveCardForDetail(null);
    }
  }, [notes, activeNote, onSaveNote, activeCardForDetail]);

  // カードの保存・更新（別ノートへの移動も含む）
  const handleSaveCard = useCallback((updatedCard: HeuristicRuleCard, targetNoteId?: string) => {
    if (!activeNote) return;

    if (targetNoteId && targetNoteId !== activeNote.id) {
      // 別のまとめノートへ移動
      const targetNote = notes.find((n) => n.id === targetNoteId);
      if (!targetNote) return;
      // 配置の墓標（v290）: 元のノートへ復活せず、移動先には残る
      recordRemovedCardPlacement(activeNote.id, updatedCard.id);
      recordAddedCardPlacement(targetNoteId, updatedCard.id);

      const currentCards = (activeNote.cards || []).filter((c) => c.id !== updatedCard.id);
      const targetCards = [...(targetNote.cards || []), updatedCard];

      onSaveNote({ ...activeNote, cards: currentCards, updatedAt: new Date().toISOString() });
      onSaveNote({ ...targetNote, cards: targetCards, updatedAt: new Date().toISOString() });
    } else {
      // 現在のまとめノート内で保存または追加
      const currentCards = activeNote.cards || [];
      const exists = currentCards.some((c) => c.id === updatedCard.id);
      // 関連問題の付け外しを墓標に残す（解除が他端末から復活しない。v290）
      const prevCard = currentCards.find((c) => c.id === updatedCard.id);
      if (prevCard) {
        const prevLinks = new Set(prevCard.relatedProblemIds || []);
        const nextLinks = new Set(updatedCard.relatedProblemIds || []);
        for (const pid of prevLinks) {
          if (!nextLinks.has(pid)) recordRemovedRelatedLink(updatedCard.id, pid);
        }
        for (const pid of nextLinks) {
          if (!prevLinks.has(pid)) recordAddedRelatedLink(updatedCard.id, pid);
        }
      }
      const nextCards = exists
        ? currentCards.map((c) => (c.id === updatedCard.id ? updatedCard : c))
        : [...currentCards, updatedCard];

      onSaveNote({
        ...activeNote,
        cards: nextCards,
        updatedAt: new Date().toISOString(),
      });
    }

    setActiveCardForDetail(null);
  }, [activeNote, notes, onSaveNote]);

  // カードの削除 (Stage B-2 / B-3: 単一アトミック削除)
  const handleDeleteCard = useCallback(async (cardId: string) => {
    if (!activeNote) return;
    if (!await confirmDialog({ message: 'この型メモカードを削除してもよろしいですか？', confirmText: '削除する', danger: true })) return;
    try {
      if (onDeleteCardFromNote) {
        await onDeleteCardFromNote(activeNote.id, cardId);
      } else {
        const res = await deleteCardFromCrossNote(activeNote.id, cardId);
        onSaveNote(res.updatedNote);
      }
    } catch (err: any) {
      console.error('Failed to delete card:', err);
      alert(`カードの削除に失敗しました: ${err?.message}`);
    }
  }, [activeNote, onDeleteCardFromNote, onSaveNote]);

  // カードの編集モーダルを開く (Stage B-3)
  const handleOpenEditCard = useCallback((card: HeuristicRuleCard) => {
    if (!activeNote) return;
    setCardForEditing(card);
    setIsCardFormModalOpen(true);
  }, [activeNote]);

  // カードの複製
  const handleDuplicateCard = useCallback((card: HeuristicRuleCard) => {
    if (!activeNote) return;
    const now = new Date().toISOString();
    const duplicated: HeuristicRuleCard = {
      ...card,
      id: `hcard_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${card.title} (コピー)`,
      order: (activeNote.cards || []).length,
      createdAt: now,
      updatedAt: now,
    };
    onSaveNote({
      ...activeNote,
      cards: [...(activeNote.cards || []), duplicated],
      updatedAt: now,
    });
  }, [activeNote, onSaveNote]);

  // カードのテーマ変更
  const handleMoveCardTheme = useCallback((cardId: string, newThemeId: string | null) => {
    if (!activeNote) return;
    const nextCards = (activeNote.cards || []).map((c) =>
      c.id === cardId ? { ...c, themeId: newThemeId, updatedAt: new Date().toISOString() } : c
    );
    onSaveNote({
      ...activeNote,
      cards: nextCards,
      updatedAt: new Date().toISOString(),
    });
  }, [activeNote, onSaveNote]);

  // カードの分割確定
  const handleConfirmSplitCard = useCallback((
    newCard1: Partial<HeuristicRuleCard>,
    newCard2: Partial<HeuristicRuleCard>,
    replaceOriginal: boolean
  ) => {
    if (!activeNote || !splitModalCard) return;
    const now = new Date().toISOString();
    const existing = activeNote.cards || [];

    const card1: HeuristicRuleCard = {
      id: `hcard_${Date.now()}_1_${Math.random().toString(36).slice(2, 6)}`,
      noteId: activeNote.id,
      themeId: splitModalCard.themeId,
      title: newCard1.title || '分割カード1',
      content: newCard1.content || '',
      relatedProblemIds: newCard1.relatedProblemIds || [],
      order: existing.length,
      createdAt: now,
      updatedAt: now,
    };

    const card2: HeuristicRuleCard = {
      id: `hcard_${Date.now()}_2_${Math.random().toString(36).slice(2, 6)}`,
      noteId: activeNote.id,
      themeId: splitModalCard.themeId,
      title: newCard2.title || '分割カード2',
      content: newCard2.content || '',
      relatedProblemIds: newCard2.relatedProblemIds || [],
      order: existing.length + 1,
      createdAt: now,
      updatedAt: now,
    };

    if (replaceOriginal) {
      // 分割で置き換えた元カードは削除として墓標に残す（v290）
      recordLocalDeletedHeuristicCardId(splitModalCard.id);
    }
    let nextCards = replaceOriginal
      ? existing.filter((c) => c.id !== splitModalCard.id)
      : [...existing];

    nextCards = [...nextCards, card1, card2];

    onSaveNote({
      ...activeNote,
      cards: nextCards,
      updatedAt: now,
    });
    setSplitModalCard(null);
  }, [activeNote, splitModalCard, onSaveNote]);

  // カードの統合確定
  const handleConfirmMergeCards = useCallback((
    mergedCardPartial: Partial<HeuristicRuleCard>,
    deleteSources: boolean
  ) => {
    if (!activeNote || !cardsToMerge || cardsToMerge.length === 0) return;
    const now = new Date().toISOString();
    const existing = activeNote.cards || [];
    const sourceIds = new Set(cardsToMerge.map((c) => c.id));

    const mergedCard: HeuristicRuleCard = {
      id: `hcard_${Date.now()}_m_${Math.random().toString(36).slice(2, 6)}`,
      noteId: activeNote.id,
      themeId: mergedCardPartial.themeId ?? null,
      title: mergedCardPartial.title || '統合型メモ',
      content: mergedCardPartial.content || '',
      relatedProblemIds: mergedCardPartial.relatedProblemIds || [],
      order: existing.length,
      createdAt: now,
      updatedAt: now,
    };

    if (deleteSources) {
      // 統合で消した元カードは削除として墓標に残す（v290）
      for (const sourceId of sourceIds) recordLocalDeletedHeuristicCardId(sourceId);
    }
    const nextCards = deleteSources
      ? existing.filter((c) => !sourceIds.has(c.id))
      : [...existing];

    nextCards.push(mergedCard);

    onSaveNote({
      ...activeNote,
      cards: nextCards,
      updatedAt: now,
    });
    setCardsToMerge(null);
    setSelectedCardIdsForMerge([]);
  }, [activeNote, cardsToMerge, onSaveNote]);

  // テーマ・カードの保存（ThemeManageModalより）
  const handleSaveThemes = useCallback((updatedThemes: CrossNoteTheme[], updatedCards: HeuristicRuleCard[]) => {
    if (!activeNote) return;
    // テーマ管理で消えたカードは削除として墓標に残す（v290）
    const nextCardIds = new Set(updatedCards.map((c) => c.id));
    for (const c of activeNote.cards || []) {
      if (!nextCardIds.has(c.id)) recordLocalDeletedHeuristicCardId(c.id);
    }
    onSaveNote({
      ...activeNote,
      themes: updatedThemes,
      cards: updatedCards,
      updatedAt: new Date().toISOString(),
    });
  }, [activeNote, onSaveNote]);

  // カードの新規手動作成モーダルを開く (Stage B-3)
  const handleOpenCreateCard = (presetThemeId?: string | null) => {
    if (!activeNote) return;
    setCardForEditing(null);
    setIsCardFormModalOpen(true);
  };

  // Keep the selection on a visible note: if nothing is selected, or the
  // selected note was moved to マイルール (pinned) / deleted, fall back to
  // the first visible note.
  useEffect(() => {
    if (visibleNotes.length === 0) return;
    const selectedIsVisible = activeNoteId
      ? visibleNotes.some((n) => n.id === activeNoteId)
      : false;
    if (!selectedIsVisible) {
      onSelectNote(visibleNotes[0].id);
    }
  }, [activeNoteId, visibleNotes, onSelectNote]);

  // When switching notes, reset to Reader View and collapse heavy sections
  const handleSelectNoteWithReset = useCallback((id: string) => {
    onSelectNote(id);
    setIsEditing(false);
    setIsProblemsOpen(false);
    setExpandedProblemIds({});
    setMobileView('detail');
    setIsListOpen(false);
  }, [onSelectNote]);

  const handleExecuteSearch = (val: string) => {
    const trimmed = val.trim();
    setSearchQuery(trimmed);
    try {
      if (trimmed) {
        sessionStorage.setItem(CROSSNOTE_SEARCH_STORAGE_KEY, trimmed);
      } else {
        sessionStorage.removeItem(CROSSNOTE_SEARCH_STORAGE_KEY);
      }
    } catch (_) {}
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    try {
      sessionStorage.removeItem(CROSSNOTE_SEARCH_STORAGE_KEY);
    } catch (_) {}
  };

  // Toggle pin: writes through to the synced note data (isPinned + updatedAt
  // bump so gist merges and the dirty signature pick the change up).
  const handleTogglePin = useCallback(
    (id: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const note = notes.find((n) => n.id === id);
      if (!note) return;
      onSaveNote({
        ...note,
        isPinned: !note.isPinned,
        updatedAt: new Date().toISOString(),
      });
    },
    [notes, onSaveNote]
  );

  // Filter & Sort visible notes (search filter only。分類タグによる
  // 絞り込みは v317 で廃止し、分野の絞り込みはフォルダ表示が担う)。
  // Pinned notes are already excluded via visibleNotes, so the pinned-first
  // comparison below never fires; it is kept harmless for safety.
  const filteredNotes = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();

    const matched = visibleNotes.filter((note) => {
      // Search filter across note name, description, field, content, theme names, and card title/content
      return (
        !q ||
        (note.title || '').toLowerCase().includes(q) ||
        (note.description || '').toLowerCase().includes(q) ||
        (note.field || '').toLowerCase().includes(q) ||
        (note.content || '').toLowerCase().includes(q) ||
        (note.themes || []).some((th) => (th.name || '').toLowerCase().includes(q)) ||
        (note.cards || []).some((c) => (c.title || '').toLowerCase().includes(q) || (c.content || '').toLowerCase().includes(q))
      );
    });

    // Sort: Pinned first, then by updatedAt descending
    return matched.sort((a, b) => {
      const aPinned = pinnedIds.includes(a.id);
      const bPinned = pinnedIds.includes(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const bTime = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return bTime - aTime;
    });
  }, [visibleNotes, deferredSearchQuery, pinnedIds]);

  // カタログの分野フォルダ表示（v207〜）: 初期表示はフォルダ一覧、
  // フォルダに入るとその分野のノートだけ、検索中は全ノート横断の
  // フラット表示。検索を消すと入っていたフォルダ（未入場なら一覧）に戻る。
  const isCatalogSearching = deferredSearchQuery.trim().length > 0;
  const catalogGroups = useMemo(
    () => groupNotesByFieldGroup(filteredNotes),
    [filteredNotes]
  );
  const showFolderList = !isCatalogSearching && openFieldGroup === null;
  const catalogNotes = useMemo(() => {
    if (isCatalogSearching) return filteredNotes;
    if (openFieldGroup === null) return [];
    return catalogGroups.find((g) => g.group === openFieldGroup)?.notes ?? [];
  }, [isCatalogSearching, filteredNotes, openFieldGroup, catalogGroups]);

  // 一覧ドロワー表示分（検索結果をフォルダで絞る。件数は catalogGroups と同じ数え方）
  const drawerNotes = useMemo(() => {
    if (drawerFieldGroup === 'all') return filteredNotes;
    return catalogGroups.find((g) => g.group === drawerFieldGroup)?.notes ?? [];
  }, [drawerFieldGroup, filteredNotes, catalogGroups]);

  // フォルダ一覧に戻った状態では複数選択を使わせない
  // （検索中に選択してから検索を消した場合など）
  useEffect(() => {
    if (showFolderList && isNoteSelectMode) handleExitNoteSelectMode();
  }, [showFolderList, isNoteSelectMode, handleExitNoteSelectMode]);

  // O(1) Problems lookup map for 1300+ problems
  const problemsMap = useMemo(() => {
    return new Map(problems.map((p) => [p.id, p]));
  }, [problems]);

  // Active note's linked problems
  const linkedProblems = useMemo(() => {
    if (!activeNote || !activeNote.relatedProblemIds || activeNote.relatedProblemIds.length === 0) return [];
    return activeNote.relatedProblemIds
      .map((id) => problemsMap.get(id))
      .filter((p): p is MathProblem => Boolean(p));
  }, [activeNote, problemsMap]);

  // Update active note
  const handleUpdateActiveNote = useCallback(
    (updates: Partial<CrossProblemNote>) => {
      if (!activeNote) return;
      const updated: CrossProblemNote = {
        ...activeNote,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      onSaveNote(updated);
    },
    [activeNote, onSaveNote]
  );

  // Create new note and automatically open in edit mode
  const handleCreateNewAndEdit = () => {
    onCreateNewNote();
    setIsEditing(true);
    setMobileView('detail');
  };

  // Image attachment abolished (fast text/markdown only)

  // Problem link handlers
  const handleToggleProblemLink = useCallback(
    (problemId: string) => {
      if (!activeNote) return;
      const current = new Set(activeNote.relatedProblemIds || []);
      if (current.has(problemId)) {
        current.delete(problemId);
        recordRemovedRelatedLink(activeNote.id, problemId);
      } else {
        current.add(problemId);
        recordAddedRelatedLink(activeNote.id, problemId);
      }
      handleUpdateActiveNote({ relatedProblemIds: Array.from(current) });
    },
    [activeNote, handleUpdateActiveNote]
  );

  const handleBatchAddLinks = useCallback(
    (problemIds: string[]) => {
      if (!activeNote || problemIds.length === 0) return;
      const current = new Set(activeNote.relatedProblemIds || []);
      problemIds.forEach((id) => {
        if (!current.has(id)) recordAddedRelatedLink(activeNote.id, id);
        current.add(id);
      });
      handleUpdateActiveNote({ relatedProblemIds: Array.from(current) });
    },
    [activeNote, handleUpdateActiveNote]
  );

  const handleBatchRemoveLinks = useCallback(
    (problemIds: string[]) => {
      if (!activeNote || problemIds.length === 0) return;
      const removeSet = new Set(problemIds);
      for (const id of activeNote.relatedProblemIds || []) {
        if (removeSet.has(id)) recordRemovedRelatedLink(activeNote.id, id);
      }
      const updated = (activeNote.relatedProblemIds || []).filter((id) => !removeSet.has(id));
      handleUpdateActiveNote({ relatedProblemIds: updated });
    },
    [activeNote, handleUpdateActiveNote]
  );

  const handleClearAllLinks = useCallback(() => {
    if (!activeNote) return;
    for (const id of activeNote.relatedProblemIds || []) {
      recordRemovedRelatedLink(activeNote.id, id);
    }
    handleUpdateActiveNote({ relatedProblemIds: [] });
  }, [activeNote, handleUpdateActiveNote]);

  // Chat handlers
  const handleChatAddExchange = useCallback((
    question: string,
    aiResponse: string,
    aiModelName?: string,
    attachedFile?: any,
    questionType?: any
  ) => {
    if (!activeNote) return;
    if (onAddCrossNoteExchange) {
      onAddCrossNoteExchange(activeNote.id, question, aiResponse, aiModelName, null, questionType);
    } else {
      const userMsg = {
        id: 'cross_ext_user_' + Date.now(),
        role: 'user' as const,
        text: question.trim() || '（外部AIへの質問）',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        attachedFile: null,
        questionType: questionType || 'general',
      };
      const modelMsg = {
        id: 'cross_ext_model_' + (Date.now() + 1),
        role: 'model' as const,
        text: aiResponse.trim(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        aiModelName: aiModelName || '外部AI',
        questionType: questionType || 'general',
      };
      handleUpdateActiveNote({
        chatHistory: [...(activeNote.chatHistory || []), userMsg, modelMsg],
      });
    }
  }, [activeNote, onAddCrossNoteExchange, handleUpdateActiveNote]);

  const handleChatDeleteMessage = useCallback((messageId: string) => {
    if (!activeNote) return;
    if (onDeleteCrossNoteMessage) {
      onDeleteCrossNoteMessage(activeNote.id, messageId);
    } else {
      recordLocalDeletedChatMessage(activeNote.id, messageId);
      handleUpdateActiveNote({
        chatHistory: (activeNote.chatHistory || []).filter((m) => m.id !== messageId),
      });
    }
  }, [activeNote, onDeleteCrossNoteMessage, handleUpdateActiveNote]);

  const handleChatEditMessage = useCallback((messageId: string, newText: string) => {
    if (!activeNote) return;
    if (onEditCrossNoteMessage) {
      onEditCrossNoteMessage(activeNote.id, messageId, newText);
    } else {
      handleUpdateActiveNote({
        chatHistory: (activeNote.chatHistory || []).map((m) => (m.id === messageId ? { ...m, text: newText } : m)),
      });
    }
  }, [activeNote, onEditCrossNoteMessage, handleUpdateActiveNote]);

  const handleChatClearHistory = useCallback(() => {
    if (!activeNote) return;
    if (onClearCrossNoteHistory) {
      onClearCrossNoteHistory(activeNote.id);
    } else {
      recordLocalDeletedChatMessages(
        activeNote.id,
        (activeNote.chatHistory || []).map((m) => m.id)
      );
      handleUpdateActiveNote({
        chatHistory: [],
      });
    }
  }, [activeNote, onClearCrossNoteHistory, handleUpdateActiveNote]);

  const isCurrentPinned = activeNote ? pinnedIds.includes(activeNote.id) : false;

  return (
    <div className="flex-1 w-full p-2 sm:p-4 lg:px-6 flex flex-col h-full min-h-[calc(100vh-65px)]">
      <NotesTabSwitcher current="crossNotes" onGoToMyRules={onGoToMyRules} />

      {/* 1. Top Header with Mode Switcher & Actions */}
      <div className="mb-3 bg-white border border-slate-200/90 rounded-xl px-3.5 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-700 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="text-xs font-bold tracking-wide text-slate-500 shrink-0 flex items-center gap-1.5">
              <span>型メモ</span>
              <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/60 hidden sm:inline">
                図・条件・手順の型
              </span>
            </h2>
            <span className="text-xs font-bold text-slate-500">
              全{visibleNotes.length}件の知見
            </span>
          </div>
        </div>

        {/* Display Mode Toggle & New Note Button */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* View Mode Switcher */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setDisplayMode('catalog');
                try {
                  sessionStorage.setItem(CROSSNOTE_DISPLAY_MODE_STORAGE_KEY, 'catalog');
                } catch (_) {}
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                displayMode === 'catalog'
                  ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>📑 全件カタログ一覧</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDisplayMode('focus');
                try {
                  sessionStorage.setItem(CROSSNOTE_DISPLAY_MODE_STORAGE_KEY, 'focus');
                } catch (_) {}
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                displayMode === 'focus'
                  ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns className="w-3.5 h-3.5" />
              <span>🗂️ 分野別フォーカス</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCreateNewAndEdit}
            className="min-h-[44px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>新規型メモを書く</span>
          </button>
          {onOpenSopPaste && (
            <button
              type="button"
              onClick={onOpenSopPaste}
              className="min-h-[44px] px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 active:scale-95 text-indigo-800 border border-indigo-200 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>AI出力を貼ってノート化</span>
            </button>
          )}
        </div>
      </div>

      {/* ノート提案の受信箱（v197〜。提案は巡回ドキュメント経由で届く） */}
      {onApplyProposalNotes && onSetNoteProposalStatus && (
        <NoteProposalInbox
          openSignal={proposalInboxOpenSignal}
          proposals={noteProposals}
          notes={notes}
          problems={problems}
          onApplyProposalNotes={onApplyProposalNotes}
          onSetProposalStatus={onSetNoteProposalStatus}
          onBeforeBulkApply={onBeforeBulkNoteProposalApply}
        />
      )}

      {/* ================= MODE 1: ALL-IN-ONE CATALOG VIEW (全件カタログ一覧) ================= */}
      {displayMode === 'catalog' && (
        <div className="space-y-3.5 flex-1 flex flex-col min-h-0">
          {/* Top Filter & Search Bar */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-xs font-bold text-slate-500">
                表示中: <strong className="text-slate-700 font-extrabold">{showFolderList ? filteredNotes.length : catalogNotes.length}</strong> / 全{visibleNotes.length}件
              </span>
            </div>

            {/* 操作ボタン列（分類タグの絞り込みチップは v317 で廃止） */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
              <button
                type="button"
                onClick={() => setIsFieldModalOpen(true)}
                className="min-h-[44px] px-2.5 py-1.5 rounded-lg font-bold shrink-0 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 transition-all flex items-center gap-1 cursor-pointer text-xs ml-auto"
                title="分野（化学、生物、物理、地学など）を追加・編集・整理"
              >
                <Folder className="w-3.5 h-3.5 text-blue-600" />
                <span>⚙️ 分野管理</span>
              </button>
              {!showFolderList && (
              <button
                type="button"
                data-testid="crossnote-select-mode-btn"
                onClick={() => {
                  if (isNoteSelectMode) {
                    handleExitNoteSelectMode();
                  } else {
                    setIsNoteSelectMode(true);
                  }
                }}
                className={`min-h-[44px] px-2.5 py-1.5 rounded-lg font-bold shrink-0 border transition-all flex items-center gap-1 cursor-pointer text-xs ${
                  isNoteSelectMode
                    ? 'bg-blue-100 text-blue-800 border-blue-300'
                    : 'bg-white hover:bg-blue-50 text-slate-600 hover:text-slate-900 border-slate-200'
                }`}
                title="ノートを複数選んで、大分類をまとめて変更"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{isNoteSelectMode ? '選択を終了' : '複数選択'}</span>
              </button>
              )}
            </div>

            {/* Quick Search with Search Button (Fully Isolated from Parent Re-renders) */}
            <SearchInputBar
              value={searchQuery}
              placeholder="型メモのタイトル、合図、手順で検索 (Enterで確定)..."
              size="md"
              onSearch={handleExecuteSearch}
              onClear={handleClearSearch}
            />
          </div>

          {/* 一括変更の結果表示 */}
          {bulkResultMessage && (
            <div
              data-testid="crossnote-bulk-result"
              className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2"
            >
              <span>{bulkResultMessage}</span>
              <button
                type="button"
                onClick={() => setBulkResultMessage(null)}
                className="p-0.5 text-emerald-600 hover:text-emerald-900 rounded cursor-pointer shrink-0"
                title="閉じる" aria-label="閉じる"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 複数選択モードの操作バー */}
          {isNoteSelectMode && (
            <div
              data-testid="crossnote-bulk-bar"
              className="bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-2"
            >
              <span className="text-xs font-extrabold text-blue-800">
                {selectedNoteIds.size}件選択中
              </span>
              <button
                type="button"
                data-testid="crossnote-bulk-select-all-btn"
                onClick={() => setSelectedNoteIds(new Set(catalogNotes.map((n) => n.id)))}
                className="min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-blue-100 text-blue-700 font-bold rounded-lg text-[11px] border border-blue-200 transition-colors cursor-pointer"
              >
                表示中を全選択
              </button>
              <button
                type="button"
                data-testid="crossnote-bulk-field-btn"
                onClick={handleOpenBulkFieldModal}
                disabled={selectedNoteIds.size === 0}
                className="min-h-[44px] px-3 py-1.5 bg-blue-100 hover:bg-blue-200 disabled:opacity-50 disabled:cursor-not-allowed text-blue-800 border border-blue-300 font-extrabold rounded-lg text-[11px] transition-colors cursor-pointer"
              >
                分野を変更
              </button>
              <button
                type="button"
                data-testid="crossnote-bulk-perm-btn"
                onClick={() => setIsBulkPermModalOpen(true)}
                disabled={selectedNoteIds.size === 0}
                className="min-h-[44px] px-3 py-1.5 bg-violet-100 hover:bg-violet-200 disabled:opacity-50 disabled:cursor-not-allowed text-violet-800 border border-violet-300 font-extrabold rounded-lg text-[11px] transition-colors cursor-pointer"
              >
                書き込み許可
              </button>
              <button
                type="button"
                onClick={() => setSelectedNoteIds(new Set())}
                disabled={selectedNoteIds.size === 0}
                className="min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-600 font-bold rounded-lg text-[11px] border border-slate-200 transition-colors cursor-pointer"
              >
                選択解除
              </button>
              <button
                type="button"
                onClick={handleExitNoteSelectMode}
                className="min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-600 font-bold rounded-lg text-[11px] border border-slate-200 transition-colors cursor-pointer ml-auto"
              >
                終了
              </button>
            </div>
          )}

          {/* Catalog Cards Grid */}
          <div className="flex-1 overflow-y-auto custom-scrollbar pr-0.5">
            {filteredNotes.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-12 text-center text-slate-500 space-y-3 my-4">
                <FileText className="w-10 h-10 mx-auto text-slate-300" />
                <p className="text-sm font-bold text-slate-600">該当する型メモが見つかりませんでした</p>
                <p className="text-xs text-slate-500">検索キーワードを変更するか、フィルターを「すべて」に切り替えてください。</p>
                <button
                  type="button"
                  onClick={handleCreateNewAndEdit}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl shadow-2xs transition-all inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>新しい型メモを作成する</span>
                </button>
              </div>
            ) : showFolderList ? (
              <div
                data-testid="crossnote-folder-list"
                className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 pb-12"
              >
                {catalogGroups.map(({ group, notes: groupNotes }) => (
                  <button
                    key={group}
                    type="button"
                    data-testid="crossnote-field-folder"
                    data-group={group}
                    onClick={() => handleEnterFieldFolder(group)}
                    className="bg-white hover:bg-blue-50/40 border border-slate-200 hover:border-blue-300 transition-all duration-200 rounded-2xl p-4 sm:p-5 shadow-2xs hover:shadow-md cursor-pointer flex flex-col items-start gap-1.5 text-left group"
                  >
                    <Folder className="w-9 h-9 text-amber-500 fill-amber-200" />
                    <span className="text-sm sm:text-base font-bold text-slate-800 leading-snug group-hover:text-blue-700">
                      {group}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">{groupNotes.length}件</span>
                  </button>
                ))}
              </div>
            ) : (
              <>
                {!isCatalogSearching && openFieldGroup && (
                  <div className="flex items-center gap-2.5 mb-3">
                    <button
                      type="button"
                      data-testid="crossnote-folder-back-btn"
                      onClick={handleLeaveFieldFolder}
                      className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 rounded-lg text-xs font-extrabold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>フォルダ一覧</span>
                    </button>
                    <span
                      data-testid="crossnote-open-folder-name"
                      data-group={openFieldGroup}
                      className="flex items-center gap-1.5 text-sm font-bold text-slate-800 min-w-0"
                    >
                      <Folder className="w-5 h-5 text-amber-500 fill-amber-200 shrink-0" />
                      <span className="truncate">{openFieldGroup}</span>
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">{catalogNotes.length}件</span>
                    </span>
                  </div>
                )}
                {catalogNotes.length === 0 ? (
                  <div
                    data-testid="crossnote-folder-empty"
                    className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-12 text-center text-slate-500 space-y-3 my-4"
                  >
                    <Folder className="w-10 h-10 mx-auto text-slate-300" />
                    <p className="text-sm font-bold text-slate-600">このフォルダにはノートがありません</p>
                    <button
                      type="button"
                      data-testid="crossnote-folder-empty-back-btn"
                      onClick={handleLeaveFieldFolder}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl shadow-2xs transition-all inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>フォルダ一覧に戻る</span>
                    </button>
                  </div>
                ) : (
              // v366: 一覧は題名と分野だけの1行リスト（プレビュー・バッジ列・ボタン列は外し、
              // 編集・移行・削除は開いた先の詳細画面から。未対応コメント件数だけ残す）
              <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs divide-y divide-slate-100 overflow-hidden mb-12">
                {catalogNotes.map((note) => {
                  const isBulkSelected = isNoteSelectMode && selectedNoteIds.has(note.id);
                  const openComments = openNoteCommentCount(note);
                  return (
                    <div
                      key={note.id}
                      data-testid="crossnote-note-card"
                      data-note-id={note.id}
                      onClick={() => {
                        if (isNoteSelectMode) {
                          handleToggleNoteSelection(note.id);
                          return;
                        }
                        onSelectNote(note.id);
                        setDisplayMode('focus');
                        setIsEditing(false);
                        setIsProblemsOpen(false);
                        setExpandedProblemIds({});
                        setMobileView('detail');
                      }}
                      className={`flex items-center gap-2 px-3 py-2.5 min-h-[44px] cursor-pointer transition-colors group ${
                        isBulkSelected ? 'bg-blue-50' : 'hover:bg-blue-50/40'
                      }`}
                    >
                      {isNoteSelectMode && (
                        <span
                          data-testid="crossnote-select-checkbox"
                          className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                            isBulkSelected
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-300 text-transparent'
                          }`}
                        >
                          <CheckSquare className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <h3 className="flex-1 min-w-0 truncate text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                        {note.title || '（無題の型メモ）'}
                      </h3>
                      {openComments > 0 && (
                        <span data-testid="crossnote-open-comments-badge" className="shrink-0 text-[10px] font-extrabold text-amber-800 bg-yellow-100 border border-yellow-300 px-1.5 py-0.5 rounded">
                          💬 未対応{openComments}件
                        </span>
                      )}
                      {isNoteSelectMode && (
                        <span className="shrink-0 text-[11px] font-bold text-blue-600">
                          {isBulkSelected ? '選択中' : 'タップで選択'}
                        </span>
                      )}
                      <span className="shrink-0 text-[11px] font-bold text-slate-500">
                        {resolveNoteFieldGroup(note)}
                      </span>
                      {!isNoteSelectMode && (
                        <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ノート一覧を開く浮きボタン（右端のスクロールボタン列の上、v153） */}
      {displayMode === 'focus' && !isListOpen && (
        <button
          type="button"
          id="crossnote-list-open-btn"
          onClick={handleOpenList}
          className="fixed right-4 sm:right-6 md:right-8 bottom-[calc(12.75rem+env(safe-area-inset-bottom))] sm:bottom-[calc(13.25rem+env(safe-area-inset-bottom))] z-30 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 shadow-md hover:shadow-lg flex flex-col items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer no-print animate-fadeIn"
          title={drawerFieldGroup === 'all' ? 'ノート一覧を開く' : `ノート一覧を開く（${drawerFieldGroup}で絞り込み中）`}
          aria-label={drawerFieldGroup === 'all' ? 'ノート一覧を開く' : `ノート一覧を開く。${drawerFieldGroup}で絞り込み中`}
          data-field-group={drawerFieldGroup}
        >
          <PanelLeftOpen className="w-5 h-5 sm:w-6 sm:h-6" />
          <span className="text-[8px] font-black leading-none mt-0.5">一覧</span>
          {drawerFieldGroup !== 'all' && (
            <span data-testid="crossnote-list-filter-dot" className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white" aria-hidden="true" />
          )}
        </button>
      )}

      {/* 本文クイック編集の浮きボタン（v197〜。詳細の読み画面だけ・移動ボタンは付けない） */}
      {displayMode === 'focus' && activeNote && !isEditing && !isQuickEditing && !isListOpen && (
        <button
          type="button"
          data-testid="crossnote-quick-edit-btn"
          onClick={() => {
            setIsOriginalNoteOpen(true);
            setIsQuickEditing(true);
          }}
          className="fixed right-4 sm:right-6 md:right-8 bottom-[calc(16.25rem+env(safe-area-inset-bottom))] sm:bottom-[calc(16.75rem+env(safe-area-inset-bottom))] z-30 h-11 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-lg flex items-center transition-all duration-200 active:scale-95 cursor-pointer no-print animate-fadeIn"
          title="本文だけをその場で編集"
          aria-label="本文を編集"
        >
          <span>✎ 編集</span>
        </button>
      )}

      {/* ================= MODE 2: 2-PANE UNIT FOCUS VIEW (分野別フォーカス) ================= */}
      {displayMode === 'focus' && (
        <div className="flex-1 flex flex-col md:flex-row gap-3.5 items-start min-h-0 w-full">
          
          {/* Left Pane: 2-Stage Category Navigation & Note Cards List (Expanded) */}
          {isListOpen && (
            <>
              <div
                className="fixed inset-0 bg-slate-900/40 z-40 animate-fadeIn"
                onClick={handleCloseList}
                aria-hidden="true"
              />
              <div
                id="crossnote-list-drawer"
                className="fixed inset-y-0 left-0 z-50 w-[380px] max-w-[92vw] bg-white shadow-2xl border-r border-slate-200 p-3 flex flex-col gap-2.5 overflow-hidden animate-in slide-in-from-left duration-200"
              >
              {/* Stage 1: Category Filter Strip (Clean & Compact) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-slate-700 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-600" />
                    <span>型メモ一覧</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500">
                      表示中: {drawerNotes.length}件
                    </span>
                    <button
                      type="button"
                      onClick={handleCloseList}
                      className="flex p-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                      title="一覧を閉じる" aria-label="一覧を閉じる"
                    >
                      <PanelLeftClose className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar text-xs">
                  <button
                    type="button"
                    onClick={() => setIsFieldModalOpen(true)}
                    className="min-h-[44px] px-2 py-1 rounded-lg font-bold shrink-0 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 transition-all flex items-center gap-1 cursor-pointer text-[10px] ml-auto"
                    title="分野管理"
                  >
                    <Folder className="w-3 h-3 text-blue-600" />
                    <span>分野管理</span>
                  </button>
                </div>

                {/* フォルダで絞り込む（v322〜。浮き「一覧」ボタンから開くドロワー内） */}
                <div data-testid="crossnote-drawer-folder-filter" className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    data-testid="crossnote-drawer-folder-chip"
                    data-group="all"
                    aria-pressed={drawerFieldGroup === 'all'}
                    onClick={() => setDrawerFieldGroup('all')}
                    className={`px-2.5 py-1.5 rounded-full font-extrabold shrink-0 border text-[11px] cursor-pointer min-h-[44px] ${
                      drawerFieldGroup === 'all'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
                    }`}
                  >
                    すべて {filteredNotes.length}
                  </button>
                  {catalogGroups.map(({ group, notes: groupNotes }) => (
                    <button
                      key={group}
                      type="button"
                      data-testid="crossnote-drawer-folder-chip"
                      data-group={group}
                      aria-pressed={drawerFieldGroup === group}
                      onClick={() => setDrawerFieldGroup(group)}
                      className={`px-2.5 py-1.5 rounded-full font-extrabold shrink-0 border text-[11px] cursor-pointer min-h-[44px] ${
                        drawerFieldGroup === group
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      {group} {groupNotes.length}
                    </button>
                  ))}
                </div>
                {drawerFieldGroup !== 'all' && (
                  <p data-testid="crossnote-drawer-filtering-note" className="text-[11px] font-bold text-blue-700">
                    📁 {drawerFieldGroup} のノートだけ表示中（{drawerNotes.length}件）
                  </p>
                )}

                {/* Quick Search with Search Button (Fully Isolated from Parent Re-renders) */}
                <SearchInputBar
                  value={searchQuery}
                  placeholder="キーワードで探す (Enterで確定)..."
                  size="sm"
                  onSearch={handleExecuteSearch}
                  onClear={handleClearSearch}
                />
              </div>

              {/* Stage 2: Filtered Note Cards List (100% Full-Text Title, no ellipsis) */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 custom-scrollbar">
                {drawerNotes.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 space-y-2">
                    <FileText className="w-8 h-8 mx-auto text-slate-300" />
                    <p className="text-xs font-bold">該当する型メモがありません</p>
                    <button
                      type="button"
                      onClick={handleCreateNewAndEdit}
                      className="text-xs text-blue-600 hover:underline font-bold"
                    >
                      新しい型メモを書く
                    </button>
                  </div>
                ) : (
                  drawerNotes.map((note) => {
                    const isActive = note.id === activeNoteId;
                    const openComments = openNoteCommentCount(note);

                    return (
                      <div
                        key={note.id}
                        data-testid="crossnote-drawer-note-card"
                        data-note-id={note.id}
                        onClick={() => handleSelectNoteWithReset(note.id)}
                        className={`flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl border transition-all cursor-pointer text-left group ${
                          isActive
                            ? 'bg-blue-50/80 border-blue-400 shadow-2xs ring-1 ring-blue-400/40'
                            : 'bg-white border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/70'
                        }`}
                      >
                        <h3 className={`flex-1 min-w-0 truncate text-xs sm:text-sm font-black ${
                          isActive ? 'text-blue-950' : 'text-slate-800'
                        }`}>
                          {note.title || '無題の型メモ'}
                        </h3>
                        {openComments > 0 && (
                          <span data-testid="crossnote-open-comments-badge" className="shrink-0 text-[10px] font-extrabold text-amber-800 bg-yellow-100 px-1.5 py-0.5 rounded border border-yellow-300">
                            💬 未対応{openComments}件
                          </span>
                        )}
                        <span className="shrink-0 text-[11px] font-bold text-slate-500">
                          {resolveNoteFieldGroup(note)}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                      </div>
                    );
                  })
                )}
              </div>
              </div>
            </>)}

          {/* Right Pane: Reading Mode (Default) OR Edit Mode */}
          <div 
            className="flex-1 min-w-0 w-full bg-white rounded-xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 flex flex-col gap-4 min-h-[520px]"
          >
            {activeNote ? (
              <>
                {/* Header Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    {/* Mobile Back Button */}
                    <button
                      type="button"
                      onClick={handleOpenList}
                      className="md:hidden p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center gap-1 text-xs font-bold"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>一覧</span>
                    </button>

                    {isCurrentPinned && (
                      <span className="text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200/60 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Pin className="w-3 h-3 fill-amber-400" />
                        <span>重要ピン留め</span>
                      </span>
                    )}
                  </div>

                  {/* Right Action Controls */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isEditing ? null : (
                      /* Reader View Controls */
                      <>
                        <button
                          type="button"
                          onClick={() => handleTogglePin(activeNote.id)}
                          className={`p-1.5 rounded-lg border text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            isCurrentPinned
                              ? 'bg-amber-50 border-amber-300 text-amber-700'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                          title="マイルールへ移行"
                        >
                          <Pin className={`w-3.5 h-3.5 ${isCurrentPinned ? 'fill-amber-400 text-amber-500' : ''}`} />
                          <span className="hidden sm:inline">マイルールへ移行</span>
                        </button>

                        {onMoveNoteToFreeInsight && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (await confirmDialog({ message: (activeNote.relatedProblemIds || []).length > 0
                                  ? `「${activeNote.title || 'この型メモ'}」を、リンク先の問題の気づきメモに追加しますか？（余計な見出し等は取り除いて統合し、ノートからは削除されます）`
                                  : `「${activeNote.title || 'この型メモ'}」を気づき置き場へ移しますか？（ノートからは削除されます）`, confirmText: '移す' })) {
                                onMoveNoteToFreeInsight(activeNote);
                              }
                            }}
                            className="min-h-[44px] px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                            title="問題に紐づかない気づきとして、気づきメモ一覧へ移す"
                          >
                            <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                            <span className="hidden sm:inline">💡 気づき置き場へ移す</span>
                            <span className="sm:hidden">気づきへ</span>
                          </button>
                        )}

                        {onMigrateToSolutionDict && (
                          <button
                            type="button"
                            onClick={() => setMigratingNote(activeNote)}
                            className="min-h-[44px] px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                            title="この型メモを手順メモへ移行（移動/複製）"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                            <span className="hidden sm:inline">⇄ 手順メモへ移行</span>
                            <span className="sm:hidden">手順メモへ</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="min-h-[44px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>✏️ 編集する</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmDialog({ message: `「${activeNote.title || 'この型メモ'}」を削除しますか？`, confirmText: '削除する', danger: true })) {
                              onDeleteNote(activeNote.id);
                              setMobileView('list');
                            }
                          }}
                          className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="削除" aria-label="削除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* ================= READING MODE (Default) ================= */}
                {!isEditing && (
                  <div className="space-y-4 flex-1 flex flex-col">
                    {/* Summary Note Header & Metadata */}
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold bg-blue-100 text-blue-800 px-2.5 py-0.5 rounded-full">
                            {activeNote.field || '分野: 全般'}
                          </span>
                          {activeNote.description && (
                            <span className="text-xs text-slate-600 font-medium">
                              {activeNote.description}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono">
                          更新: {activeNote.updatedAt ? new Date(activeNote.updatedAt).toLocaleDateString('ja-JP') : '-'}
                        </span>
                      </div>

                      <h1 className="text-lg sm:text-2xl font-extrabold text-slate-900 leading-tight break-words whitespace-normal tracking-tight">
                        {activeNote.title || '無題のまとめノート'}
                      </h1>

                      {/* Action Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                        {SHOW_RULE_CARDS && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {/* 整理モード（箇条書きからカード化）ボタン */}
                          <button
                            type="button"
                            onClick={() => setIsBulletModalOpen(true)}
                            className="min-h-[44px] px-3 py-1.5 bg-blue-100 hover:bg-blue-200 text-blue-800 border border-blue-300 rounded-xl font-extrabold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                            title="まとめノート本文の箇条書きを安全にカード化"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                            <span>⚡ 整理モード（箇条書きカード化）</span>
                          </button>

                          {/* 型メモカードの新規作成 */}
                          <button
                            type="button"
                            onClick={() => handleOpenCreateCard()}
                            className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold transition-all flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>＋ カード新規作成</span>
                          </button>

                          {/* テーマ管理 */}
                          <button
                            type="button"
                            onClick={() => setIsThemeModalOpen(true)}
                            className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold transition-all flex items-center gap-1 cursor-pointer"
                          >
                            <Tag className="w-3.5 h-3.5 text-slate-500" />
                            <span>テーマ管理 ({(activeNote.themes || []).length})</span>
                          </button>
                        </div>
                        )}

                        {/* v282: 編集入口は上のヘッダーの「編集する」1つ（ここの重複は外した） */}
                      </div>
                    </div>

                    {/* 書き込み許可トグル（v199〜） */}
                    <DirectWriteToggle note={activeNote} onSaveNote={onSaveNote} testIdPrefix="crossnote" />

                    {SHOW_RULE_CARDS && (<>
                    {/* Stats & Batch Selection Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <div className="flex items-center gap-3 text-xs font-bold text-slate-600 flex-wrap">
                        <span>独立カード: <strong className="text-slate-700 font-extrabold">{(activeNote.cards || []).length}件</strong></span>
                        <span className="text-slate-300">|</span>
                        <span>テーマ数: <strong className="text-indigo-600 font-black">{(activeNote.themes || []).length}個</strong></span>
                        <span className="text-slate-300">|</span>
                        <span>
                          未分類:{' '}
                          <strong className="text-slate-700 font-black">
                            {unclassifiedCount}件
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* すべて展開 / すべて折りたたみトグルボタン */}
                        {((activeNote.themes || []).length > 0 || unclassifiedCount > 0) && (
                          <button
                            type="button"
                            onClick={handleToggleAllSections}
                            className="min-h-[44px] px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-200/90 rounded-lg text-xs font-bold shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
                            title={areAllSectionsCollapsed ? 'すべてのテーマ・未分類セクションを展開' : 'すべてのテーマ・未分類セクションを折りたたむ'}
                            aria-label={areAllSectionsCollapsed ? 'すべて展開' : 'すべて折りたたみ'}
                          >
                            {areAllSectionsCollapsed ? (
                              <>
                                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                                <span>すべて展開</span>
                              </>
                            ) : (
                              <>
                                <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                                <span>すべて折りたたむ</span>
                              </>
                            )}
                          </button>
                        )}

                        {/* 複数カード統合ボタン（選択時） */}
                        {selectedCardIdsForMerge.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              const toMerge = (activeNote.cards || []).filter((c) =>
                                selectedCardIdsForMerge.includes(c.id)
                              );
                              setCardsToMerge(toMerge);
                            }}
                            className="min-h-[44px] px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold shadow-sm transition-all flex items-center gap-1.5 animate-pulse cursor-pointer"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>選択した{selectedCardIdsForMerge.length}枚を統合</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 型メモカードの検索・絞り込みサブツールバー */}
                    <div className="bg-white rounded-xl border border-slate-200/90 p-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <input
                          type="text"
                          value={cardSearchQuery}
                          onChange={(e) => setCardSearchQuery(e.target.value)}
                          placeholder="カードタイトルや本文で絞り込み..."
                          className="w-full text-xs bg-transparent border-none focus:outline-none text-slate-800 placeholder-slate-400 font-medium"
                        />
                        {cardSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setCardSearchQuery('')}
                            className="p-1 text-slate-500 hover:text-slate-600 rounded cursor-pointer"
                           aria-label="検索語をクリア">
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        {/* テーマ絞り込み */}
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">テーマ:</span>
                          <select
                            value={cardThemeFilter}
                            onChange={(e) => setCardThemeFilter(e.target.value)}
                            className="bg-slate-50 border border-slate-200 text-slate-800 text-xs rounded-lg px-2 py-1 font-bold"
                          >
                            <option value="all">全テーマ ({(activeNote.cards || []).length}枚)</option>
                            {(activeNote.themes || []).map((t) => {
                              const cCount = (activeNote.cards || []).filter((c) => c.themeId === t.id).length;
                              return (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({cCount}枚)
                                </option>
                              );
                            })}
                            <option value="unclassified">
                              未分類のみ ({unclassifiedCount}枚)
                            </option>
                          </select>
                        </div>

                        {/* 関連問題の有無絞り込み */}
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">問題:</span>
                          <select
                            value={cardProblemFilter}
                            onChange={(e) => setCardProblemFilter(e.target.value as any)}
                            className="bg-slate-50 border border-slate-200 text-slate-800 text-xs rounded-lg px-2 py-1 font-bold"
                          >
                            <option value="all">全て</option>
                            <option value="has">関連問題あり</option>
                            <option value="none">関連問題なし</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Themes & Independent Cards Section */}
                    <div className="space-y-4">
                      {/* 1. Theme-based Accordions */}
                      {(activeNote.themes || [])
                        .filter((theme) => cardThemeFilter === 'all' || cardThemeFilter === theme.id)
                        .map((theme) => {
                          const allThemeCards = (activeNote.cards || []).filter((c) => c.themeId === theme.id);
                          const themeCards = allThemeCards.filter((card) => {
                            if (cardSearchQuery.trim()) {
                              const q = cardSearchQuery.trim().toLowerCase();
                              if (!(card.title || '').toLowerCase().includes(q) && !(card.content || '').toLowerCase().includes(q)) return false;
                            }
                            if (cardProblemFilter === 'has' && (!card.relatedProblemIds || card.relatedProblemIds.length === 0)) return false;
                            if (cardProblemFilter === 'none' && card.relatedProblemIds && card.relatedProblemIds.length > 0) return false;
                            return true;
                          });
                          const isCollapsed = !!collapsedThemes[theme.id];

                          return (
                            <div
                              key={theme.id}
                              className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden transition-all"
                            >
                              {/* Theme Accordion Header */}
                              <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between gap-3">
                                <div
                                  onClick={() => toggleThemeCollapse(theme.id)}
                                  className="flex items-center gap-2 cursor-pointer select-none flex-1 min-w-0"
                                >
                                  {isCollapsed ? (
                                    <ChevronRight className="w-4 h-4 text-slate-500" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-slate-500" />
                                  )}
                                  <h3 className="text-sm font-black text-slate-900 truncate">
                                    {theme.name}
                                  </h3>
                                  <span className="text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200/70 px-2 py-0.5 rounded-full shrink-0">
                                    {themeCards.length}枚
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleOpenCreateCard(theme.id)}
                                  className="min-h-[44px] px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>カード追加</span>
                                </button>
                              </div>

                              {/* Theme Cards List */}
                              {!isCollapsed && (
                                <div className="p-3 sm:p-4">
                                  {themeCards.length === 0 ? (
                                    <div className="text-center py-6 text-slate-500 text-xs">
                                      {allThemeCards.length > 0 
                                        ? '検索条件に一致するカードがありません。'
                                        : 'このテーマにはまだカードがありません。「カード追加」または箇条書きからカード化してください。'}
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-3 w-full">
                                      {themeCards.map((card) => (
                                        <div key={card.id} className="relative">
                                          <HeuristicCardItem
                                            card={card}
                                            themes={activeNote.themes || []}
                                            problems={problems}
                                            problemsMap={problemsMap}
                                            onOpenDetail={setActiveCardForDetail}
                                            onEditCard={handleOpenEditCard}
                                            onDeleteCard={handleDeleteCard}
                                            onDuplicateCard={handleDuplicateCard}
                                            onMoveTheme={handleMoveCardTheme}
                                            onOpenSplitModal={setSplitModalCard}
                                            onNextAction={onNextAction}
                                            onUndoCard={handleUndoCard}
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}

                      {/* 2. Unclassified Cards Section */}
                      {(() => {
                        if (cardThemeFilter !== 'all' && cardThemeFilter !== 'unclassified') return null;

                        // 未分類条件: themeIdがnull/undefined、または参照先テーマが存在しないカードを全て未分類として扱う
                        const allUnclassifiedCards = (activeNote.cards || []).filter(
                          (c) => !c.themeId || !existingThemeIdSet.has(c.themeId)
                        );
                        const unclassifiedCards = allUnclassifiedCards.filter((card) => {
                          if (cardSearchQuery.trim()) {
                            const q = cardSearchQuery.trim().toLowerCase();
                            if (!(card.title || '').toLowerCase().includes(q) && !(card.content || '').toLowerCase().includes(q)) return false;
                          }
                          if (cardProblemFilter === 'has' && (!card.relatedProblemIds || card.relatedProblemIds.length === 0)) return false;
                          if (cardProblemFilter === 'none' && card.relatedProblemIds && card.relatedProblemIds.length > 0) return false;
                          return true;
                        });

                        if (allUnclassifiedCards.length === 0 && (activeNote.themes || []).length > 0) return null;

                        return (
                          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden transition-all">
                            {/* Unclassified Accordion Header */}
                            <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between gap-3">
                              <div
                                onClick={() => setIsUnclassifiedOpen(!isUnclassifiedOpen)}
                                className="flex items-center gap-2 cursor-pointer select-none flex-1 min-w-0"
                              >
                                {isUnclassifiedOpen ? (
                                  <ChevronDown className="w-4 h-4 text-slate-500" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-slate-500" />
                                )}
                                <h3 className="text-sm font-black text-slate-800 truncate">
                                  未分類の型メモ
                                </h3>
                                <span className="text-[10px] font-extrabold bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full shrink-0">
                                  {unclassifiedCards.length}枚
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleOpenCreateCard(null)}
                                className="min-h-[44px] px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
                              >
                                <Plus className="w-3 h-3" />
                                <span>カード追加</span>
                              </button>
                            </div>

                            {/* Unclassified Cards List */}
                            {isUnclassifiedOpen && (
                              <div className="p-3 sm:p-4">
                                {unclassifiedCards.length === 0 ? (
                                  <div className="text-center py-6 text-slate-500 text-xs">
                                    {allUnclassifiedCards.length > 0 
                                      ? '検索条件に一致するカードがありません。'
                                      : '未分類カードはありません。'}
                                  </div>
                                ) : (
                                  <div className="flex flex-col gap-3 w-full">
                                    {unclassifiedCards.map((card) => (
                                      <div key={card.id} className="relative">
                                        <HeuristicCardItem
                                          card={card}
                                          themes={activeNote.themes || []}
                                          problems={problems}
                                          problemsMap={problemsMap}
                                          onOpenDetail={setActiveCardForDetail}
                                          onEditCard={handleOpenEditCard}
                                          onDeleteCard={handleDeleteCard}
                                          onDuplicateCard={handleDuplicateCard}
                                          onMoveTheme={handleMoveCardTheme}
                                          onOpenSplitModal={setSplitModalCard}
                                          onNextAction={onNextAction}
                                          onUndoCard={handleUndoCard}
                                        />
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* If no cards and no themes */}
                      {(!activeNote.cards || activeNote.cards.length === 0) && (!activeNote.themes || activeNote.themes.length === 0) && (
                        <div className="bg-gradient-to-b from-blue-50/40 to-slate-50 border border-blue-200/80 rounded-2xl p-8 text-center space-y-3 shadow-2xs">
                          <Sparkles className="w-8 h-8 mx-auto text-blue-500" />
                          <h3 className="text-sm font-black text-slate-900">
                            独立カードをまだ作成していません
                          </h3>
                          <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                            このまとめノートの本文に書かれた箇条書きから、1項目ずつ独立した型メモカードへ安全に自動変換できます。元の本文は消去されず完全に保護されます。
                          </p>
                          <div className="flex justify-center gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() => setIsBulletModalOpen(true)}
                              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-sm flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>箇条書きからカード化ウィザードを起動</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    </>)}

                    {/* ノート内検索バー（長いノートで読みたい箇条書きへジャンプ） */}
                    <div className="bg-white rounded-xl border border-slate-200/90 px-2.5 py-2 flex items-center gap-1.5 shadow-2xs">
                      <Search className="w-4 h-4 text-slate-500 shrink-0 ml-1" />
                      <input
                        type="text"
                        value={noteFindQuery}
                        onChange={(e) => handleNoteFindChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (noteFindTimerRef.current) clearTimeout(noteFindTimerRef.current);
                            if (noteFindCount === 0) {
                              runNoteFind(noteFindQuery);
                            } else {
                              jumpToNoteFindMatch(noteFindCurrent + (e.shiftKey ? -1 : 1));
                            }
                          }
                        }}
                        placeholder="このノート内を検索（読みたい箇条書きへジャンプ）"
                        className="flex-1 min-w-0 text-sm bg-transparent border-none focus:outline-none text-slate-800 placeholder-slate-400 font-medium"
                      />
                      {noteFindQuery && (
                        <span className="text-[11px] font-bold text-slate-500 shrink-0 px-1">
                          {noteFindCount > 0 ? `${noteFindCurrent + 1} / ${noteFindCount}件` : '0件'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToNoteFindMatch(noteFindCurrent - 1)}
                        disabled={noteFindCount === 0}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        title="前の一致へ" aria-label="前の一致へ"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToNoteFindMatch(noteFindCurrent + 1)}
                        disabled={noteFindCount === 0}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        title="次の一致へ" aria-label="次の一致へ"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                      {noteFindQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            if (noteFindTimerRef.current) clearTimeout(noteFindTimerRef.current);
                            setNoteFindQuery('');
                            runNoteFind('');
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                          title="検索をクリア" aria-label="検索をクリア"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* 3. Collapsible Accordion: まとめノート本文・全体メモ (データ完全保護) */}
                    <div className="border border-slate-200/90 rounded-2xl overflow-hidden bg-white shadow-2xs">
                      <button
                        type="button"
                        onClick={() => setIsOriginalNoteOpen(!isOriginalNoteOpen)}
                        className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100/80 flex items-center justify-between text-xs font-black text-slate-800 transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-blue-600" />
                          <span>まとめノート本文・全体メモ（元データ100%保持）</span>
                        </span>
                        <div className="flex items-center gap-2">
                          {isOriginalNoteOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
                        </div>
                      </button>

                      {isOriginalNoteOpen && (
                        <div ref={noteBodyRef} className="note-reading-body p-5 sm:p-6 bg-slate-50/50 border-t border-slate-200/70 text-slate-800 font-sans">
                          {isQuickEditing ? (
                            <NoteQuickEdit
                              key={activeNote.id}
                              testIdPrefix="crossnote"
                              floatingActionsClassName="fixed right-4 sm:right-6 md:right-8 bottom-[calc(16.25rem+env(safe-area-inset-bottom))] sm:bottom-[calc(16.75rem+env(safe-area-inset-bottom))] z-30 flex flex-col items-end gap-2 no-print animate-fadeIn"
                              initialContent={activeNote.content || ''}
                              onSave={(content) => {
                                onSaveNote({ ...activeNote, content, updatedAt: new Date().toISOString() });
                                setIsQuickEditing(false);
                              }}
                              onCancel={() => setIsQuickEditing(false)}
                              onOpenFullEdit={() => {
                                setIsQuickEditing(false);
                                setIsEditing(true);
                              }}
                            />
                          ) : activeNote.content ? (
                            <NoteBodyAnnotations
                              note={activeNote}
                              problems={problems}
                              folders={folders}
                              tags={tags || []}
                              onSaveNote={onSaveNote}
                              onNextAction={onNextAction}
                              testIdPrefix="crossnote"
                            />
                          ) : (
                            <p className="text-xs text-slate-500 italic">本文が入力されていません。上の「✏️ 編集する」から入力できます。</p>
                          )}
                        </div>
                      )}
                    </div>

                  {/* ノート自体へのコメント（v322〜） */}
                  <NoteWholeComments note={activeNote} onSaveNote={onSaveNote} testIdPrefix="crossnote" />
                  <NoteCommentResponses note={activeNote} problems={problems} testIdPrefix="crossnote" />

                  {/* Collapsible Accordion: Related Problems */}
                  <div className="border border-indigo-100 rounded-xl overflow-hidden bg-white shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setIsProblemsOpen(!isProblemsOpen)}
                      className="w-full px-3.5 py-2.5 bg-indigo-50/50 hover:bg-indigo-50 flex items-center justify-between text-xs font-extrabold text-indigo-950 transition-colors"
                    >
                      <span className="flex items-center gap-1.5">
                        <Link2 className="w-4 h-4 text-indigo-600" />
                        <span>この型メモを痛感した関連問題（{linkedProblems.length}問）</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span 
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsProblemPickerOpen(true);
                          }}
                          className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-white px-2 py-0.5 rounded border border-indigo-200"
                        >
                          ＋ 紐付け管理
                        </span>
                        {isProblemsOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
                      </div>
                    </button>

                    {isProblemsOpen && (
                      <div className="p-3 bg-indigo-50/20">
                        {linkedProblems.length === 0 ? (
                          <div className="text-center py-3 text-slate-500 space-y-1.5">
                            <p className="text-xs">まだ関連問題が紐付けられていません。</p>
                            <button
                              type="button"
                              onClick={() => setIsProblemPickerOpen(true)}
                              className="text-xs text-indigo-600 font-bold hover:underline"
                            >
                              ＋ 問題を検索して紐付ける
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {linkedProblems.map((prob) => {
                              const tagsList = parseProblemFields(prob.field);
                              const problemText = extractEffectiveProblemText(prob) || prob.problemText || '';
                              const isExpanded = !!expandedProblemIds[prob.id];

                              return (
                                <div
                                  key={prob.id}
                                  className="bg-white p-3 rounded-xl border border-indigo-100 shadow-2xs flex flex-col justify-between gap-2 transition-all hover:border-indigo-300"
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded truncate max-w-[140px]">
                                        {prob.university || '出典未指定'}
                                      </span>
                                      <div className="flex gap-1 flex-wrap">
                                        {tagsList.slice(0, 2).map((t, idx) => (
                                          <span key={idx} className="text-[10px] font-bold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded">
                                            {t}
                                          </span>
                                        ))}
                                      </div>
                                    </div>

                                    <h4 className="text-xs font-black text-slate-900 line-clamp-1">
                                      {prob.title || '無題の問題'}
                                    </h4>

                                    {/* Problem Statement Preview: Plain Text by default (RenderMarkdown ONLY when expanded) */}
                                    {problemText ? (
                                      <div className="text-xs text-slate-700 bg-slate-50/80 p-2.5 rounded-lg border border-slate-100">
                                        {isExpanded ? (
                                          /* 展開時: 全文を RenderMarkdown で KaTeX 数式含めリッチ表示 */
                                          <div className="max-h-72 overflow-y-auto pr-1">
                                            <RenderMarkdown text={problemText} />
                                          </div>
                                        ) : (
                                          /* 折りたたみ時: 軽量プレーンテキスト表示（RenderMarkdown を呼ばない） */
                                          <p className="text-xs text-slate-600 line-clamp-2 font-sans break-words leading-relaxed">
                                            {problemText.length > 140 ? `${problemText.slice(0, 140)}...` : problemText}
                                          </p>
                                        )}
                                        <div className="mt-1.5 flex justify-end">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              toggleExpandProblem(prob.id);
                                            }}
                                            className="min-h-[44px] text-[10px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded flex items-center gap-1 transition-colors cursor-pointer"
                                            title={isExpanded ? '問題文プレビューを折りたたむ' : '問題文プレビューを全文表示'}
                                          >
                                            <span>{isExpanded ? '折りたたむ' : '全文表示'}</span>
                                            {isExpanded ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
                                          </button>
                                        </div>
                                      </div>
                                    ) : null}
                                  </div>

                                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                    <span className="text-[10px] text-slate-500 font-mono">
                                      ID: {prob.id.length > 8 ? `${prob.id.slice(0, 8)}...` : prob.id}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onNextAction(prob.id);
                                      }}
                                      className="min-h-[44px] text-[11px] font-extrabold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95 shadow-2xs"
                                      title="この問題を次にどうするか決める"
                                    >
                                      <span>次にどうする</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* この型メモのおすすめ問題（実績＋練習セット、ローカル類似度・AI不使用） */}
                  <NoteProblemRecommendations
                    note={activeNote}
                    problems={problems}
                    onOpenProblem={onOpenProblem}
                    onNextAction={onNextAction}
                    nextActionRegisteredIds={nextActionRegisteredIds}
                  />

                  {/* このノートの下に紐づけたチートシート */}
                  <LinkedCheatSheetsSection
                    note={activeNote}
                    onSaveNote={onSaveNote}
                  />

                  {/* External AI Q&A Log Section */}
                  <CrossNoteChatSection
                    note={activeNote}
                    relatedProblems={linkedProblems}
                    onAddExchange={handleChatAddExchange}
                    onDeleteMessage={handleChatDeleteMessage}
                    onEditMessage={handleChatEditMessage}
                    onClearHistory={handleChatClearHistory}
                    onOpenLightbox={onOpenLightbox}
                    defaultOpen={true}
                  />
                </div>
              )}

              {/* ================= EDIT MODE (Shown only when editing) ================= */}
              {isEditing && (
                <div className="space-y-3 flex-1 flex flex-col">
                  <CrossNoteEditor
                    note={activeNote}
                    notes={notes}
                    problems={problems}
                    folders={folders}
                    tags={tags || []}
                    customFields={customFields}
                    onSaveFields={handleSaveFields}
                    onSaveNote={onSaveNote}
                    onComplete={() => setIsEditing(false)}
                    floatingCompleteClassName="fixed right-4 sm:right-6 md:right-8 bottom-[calc(16.25rem+env(safe-area-inset-bottom))] sm:bottom-[calc(16.75rem+env(safe-area-inset-bottom))] z-30"
                  />

                  {/* External AI Q&A Log Section in Edit Mode */}
                  <div className="pt-2">
                    <CrossNoteChatSection
                      note={activeNote}
                      relatedProblems={linkedProblems}
                      onAddExchange={handleChatAddExchange}
                      onDeleteMessage={handleChatDeleteMessage}
                      onEditMessage={handleChatEditMessage}
                      onClearHistory={handleChatClearHistory}
                      onOpenLightbox={onOpenLightbox}
                      defaultOpen={false}
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">型メモが選択されていません</h3>
              <p className="text-xs text-slate-500 max-w-sm">
                右下の一覧ボタンからメモを選択するか、新規作成ボタンを押して新しい型メモを記録してください。
              </p>
              <div className="flex items-center gap-2 pt-1 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={handleOpenList}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-extrabold shadow-2xs transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <PanelLeftOpen className="w-4 h-4 text-blue-600" />
                  <span>ノート一覧を開く</span>
                </button>
                <button
                  type="button"
                  onClick={handleCreateNewAndEdit}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-sm transition-all cursor-pointer"
                >
                  ＋ 新規型メモを書く
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )}

      {/* Problem Link Picker Modal */}
      {isProblemPickerOpen && activeNote && (
        <ProblemPickerModal
          isOpen={isProblemPickerOpen}
          onClose={() => setIsProblemPickerOpen(false)}
          problems={problems}
          folders={folders}
          tags={tags}
          activeNoteTitle={activeNote.title}
          relatedProblemIds={activeNote.relatedProblemIds || []}
          onToggleProblemLink={handleToggleProblemLink}
          onClearAllLinks={handleClearAllLinks}
          onBatchAddLinks={handleBatchAddLinks}
          onBatchRemoveLinks={handleBatchRemoveLinks}
        />
      )}

      {/* Migration to Solution Dictionary Modal */}
      {migratingNote && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-indigo-700 font-black text-base">
                <BookOpen className="w-5 h-5 text-indigo-600" />
                <span>📖 手順メモへ移行</span>
              </div>
              <button
                type="button"
                onClick={() => setMigratingNote(null)}
                className="text-slate-500 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
               aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-slate-500 font-bold">移行対象のノート:</p>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs font-bold text-slate-800">
                {migratingNote.title || '無題の型メモ'}
              </div>
              <p className="text-xs text-slate-500">
                この型メモを「手順メモ」に移行します。移行方法を選択してください：
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = migratingNote;
                  setMigratingNote(null);
                  onMigrateToSolutionDict?.(target, 'move');
                }}
                className="w-full p-3 text-left rounded-xl border border-indigo-200 hover:border-indigo-400 bg-indigo-50/50 hover:bg-indigo-50 transition-all flex items-center justify-between group cursor-pointer"
              >
                <div>
                  <div className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                    <span>🚚 手順メモへ移動（推奨）</span>
                    <span className="text-[10px] bg-indigo-200 text-indigo-800 px-1.5 py-0.2 rounded font-bold">元のノートから削除</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    型メモから削除し、手順メモへ移行して開きます（使い分けを綺麗に保ちます）。
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-indigo-600 group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = migratingNote;
                  setMigratingNote(null);
                  onMigrateToSolutionDict?.(target, 'copy');
                }}
                className="w-full p-3 text-left rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 transition-all flex items-center justify-between group cursor-pointer"
              >
                <div>
                  <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <span>📋 手順メモへ複製</span>
                    <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-bold">両方に保持</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    現在の型メモも残したまま、手順メモに新しい手順としてコピーを作成します。
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-500 group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setMigratingNote(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 箇条書きからカード化モーダル */}
      {isBulletModalOpen && activeNote && (
        <BulletToCardModal
          note={activeNote}
          isOpen={isBulletModalOpen}
          onClose={() => setIsBulletModalOpen(false)}
          onConfirmCards={handleConfirmBulletCards}
        />
      )}

      {/* テーマ管理モーダル */}
      {isThemeModalOpen && activeNote && (
        <ThemeManageModal
          themes={activeNote.themes || []}
          cards={activeNote.cards || []}
          isOpen={isThemeModalOpen}
          onClose={() => setIsThemeModalOpen(false)}
          onSaveThemes={handleSaveThemes}
        />
      )}

      {/* 型メモカード詳細・関連問題モーダル */}
      {activeCardForDetail && activeNote && (
        <HeuristicCardDetailModal
          card={activeCardForDetail}
          currentNote={activeNote}
          allNotes={notes}
          themes={activeNote.themes || []}
          problems={problems}
          isOpen={!!activeCardForDetail}
          onClose={() => setActiveCardForDetail(null)}
          onSaveCard={handleSaveCard}
          onNextAction={onNextAction}
          onUndoCard={handleUndoCard}
          onOpenEdit={handleOpenEditCard}
        />
      )}

      {/* カード分割モーダル */}
      {splitModalCard && activeNote && (
        <CardSplitModal
          card={splitModalCard}
          isOpen={!!splitModalCard}
          onClose={() => setSplitModalCard(null)}
          onConfirmSplit={handleConfirmSplitCard}
        />
      )}

      {/* カード統合モーダル */}
      {cardsToMerge && cardsToMerge.length > 0 && activeNote && (
        <CardMergeModal
          cardsToMerge={cardsToMerge}
          isOpen={!!cardsToMerge && cardsToMerge.length > 0}
          onClose={() => setCardsToMerge(null)}
          onConfirmMerge={handleConfirmMergeCards}
        />
      )}

      {/* 大分類の一括変更モーダル（複数選択モード専用。分類タグの一括変更は v317 で廃止） */}
      {isBulkFieldModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            data-testid="crossnote-bulk-field-modal"
            className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-md w-full max-h-[85vh] flex flex-col p-4 text-slate-800"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3 shrink-0">
              <h4 className="font-extrabold text-slate-800 text-sm flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-blue-600" />
                <span>分野の一括変更（{selectedNoteIds.size}件）</span>
              </h4>
              <button
                type="button"
                onClick={() => setIsBulkFieldModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 rounded-full cursor-pointer"
               aria-label="閉じる">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
              {/* 大分類 */}
              <div>
                <p className="text-xs font-extrabold text-slate-700 mb-1.5">大分類（分野）</p>
                <select
                  data-testid="crossnote-bulk-field-select"
                  value={bulkField}
                  onChange={(e) => setBulkField(e.target.value)}
                  className="w-full text-xs px-2.5 py-2 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                >
                  <option value="">変更しない</option>
                  {customFields.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-3 border-t border-slate-100 mt-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsBulkFieldModalOpen(false)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-all cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                data-testid="crossnote-bulk-apply-btn"
                onClick={handleApplyBulkFields}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-lg transition-all cursor-pointer"
              >
                {selectedNoteIds.size}件に適用する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 書き込み許可の一括変更モーダル（複数選択モード専用・v205〜） */}
      {isBulkPermModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            data-testid="crossnote-bulk-perm-modal"
            className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-md w-full flex flex-col p-4 text-slate-800"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3 shrink-0">
              <h4 className="font-extrabold text-slate-800 text-sm flex items-center gap-1.5">
                <Pencil className="w-4 h-4 text-violet-600" />
                <span>書き込み許可の一括変更（{selectedNoteIds.size}件）</span>
              </h4>
              <button
                type="button"
                onClick={() => setIsBulkPermModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 rounded-full cursor-pointer"
               aria-label="閉じる">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed mb-3">
              許可を付けたノートは、提案が届いたら承認を待たずに自動で本文へ反映されます。本文・分野・ピンは変わりません。
            </p>
            <div className="space-y-2">
              <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-violet-50/60">
                <input
                  type="radio"
                  name="crossnote-bulk-perm"
                  data-testid="crossnote-bulk-perm-on"
                  checked={bulkPermValue === true}
                  onChange={() => setBulkPermValue(true)}
                  className="accent-violet-600"
                />
                <span className="text-xs font-extrabold text-slate-700">許可を付ける</span>
              </label>
              <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-violet-50/60">
                <input
                  type="radio"
                  name="crossnote-bulk-perm"
                  data-testid="crossnote-bulk-perm-off"
                  checked={bulkPermValue === false}
                  onChange={() => setBulkPermValue(false)}
                  className="accent-violet-600"
                />
                <span className="text-xs font-extrabold text-slate-700">許可を外す</span>
              </label>
            </div>
            <div className="flex items-center gap-2 pt-3 border-t border-slate-100 mt-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsBulkPermModalOpen(false)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-all cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                data-testid="crossnote-bulk-perm-apply-btn"
                onClick={handleApplyBulkPermission}
                className="flex-1 py-2 bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-xs rounded-lg transition-all cursor-pointer"
              >
                {selectedNoteIds.size}件に適用する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 分野（大分類）管理モーダル */}
      {isFieldModalOpen && (
        <FieldManageModal
          fields={customFields}
          notes={notes}
          isOpen={isFieldModalOpen}
          onClose={() => setIsFieldModalOpen(false)}
          onSaveFields={handleSaveFields}
        />
      )}

      {/* 型メモカードの手動作成・編集モーダル (Stage B-3) */}
      {isCardFormModalOpen && activeNote && (
        <HeuristicCardFormModal
          isOpen={isCardFormModalOpen}
          onClose={() => {
            setIsCardFormModalOpen(false);
            setCardForEditing(null);
          }}
          editingCard={cardForEditing}
          currentNote={activeNote}
          problems={problems}
          onSaveNewCard={async (cardInput) => {
            if (onAddCardToNote) {
              await onAddCardToNote(activeNote.id, cardInput);
            } else {
              const res = await addCardToCrossNote(activeNote.id, cardInput);
              onSaveNote(res.updatedNote);
            }
          }}
          onUpdateCard={async (cardId, updates) => {
            if (onUpdateCardInNote) {
              await onUpdateCardInNote(activeNote.id, cardId, updates);
            } else {
              const res = await updateCardInCrossNote(activeNote.id, cardId, updates);
              onSaveNote(res.updatedNote);
            }
          }}
        />
      )}
    </div>
  );
});
