import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PenLine, Copy, Check, Crosshair, ExternalLink, Sparkles, HelpCircle, MessageSquare, NotebookPen } from 'lucide-react';
import { getSelectedMarkdownWithMath, copyToClipboard } from '../lib/selectionQuoteUtils';

export interface CorrectionQuoteTarget {
  recordId: string;
  sectionIdx: number | null;
}

/** 引用返信の対象（Muse の文章：日記エントリ／講評／ミス記録への書き込み） */
export interface MuseQuoteTarget {
  targetType: 'entry' | 'comment' | 'problemNote';
  targetId: string;
}

/** 問題の解説内で選択したときの、ミス記録の引用先情報 */
export interface MistakeQuoteSection {
  sectionIndex: number | null;
  sectionTitle: string | null;
  /** 引用元（v212〜）。'chat' は保存された質疑応答ノート。無ければ解説本文 */
  source?: 'chat';
  /** 引用箇所の前後の表示テキスト（v213〜、付箋メモの位置特定用） */
  anchorBefore?: string;
  anchorAfter?: string;
}

interface SelectionQuoteToolbarProps {
  targetSelector?: string;
  onAddToProblemMemo: (quotedText: string, problemId?: string | null) => void;
  onSetQuestionQuote?: (quotedText: string, problemId?: string | null) => void;
  /** 添削（保管庫）の中で選択した時の引用先。対象セクション／レコード全体の質問欄へ送る */
  onSetCorrectionQuote?: (quotedText: string, target: CorrectionQuoteTarget) => void;
  /**
   * 添削（保管庫）の問題セクションの中で選択した時に出す「ミス記録にする」（v193）。
   * レコード全体（sectionIdx=null）では出さない。引用と対象を受け取り、
   * 呼び出し側がそのセクションの問題のミス記録として下書きを開く。
   */
  onMakeCorrectionMistakeRecord?: (quotedText: string, target: CorrectionQuoteTarget) => void;
  /** Muse の文章の中で選択した時の引用返信。その文章への返信欄へ送る */
  onSetMuseQuote?: (quotedText: string, target: MuseQuoteTarget) => void;
  /**
   * 問題の解説内、または保存された質疑応答ノート内（v212〜）で選択したときだけ出す
   * 「ミス記録にする」。引用テキストと、選択位置から特定できた章（できなければ null）
   * を受け取る。質疑応答ノートからの引用は section.source='chat'・
   * sectionTitle='保存された質疑応答ノート' で届く。
   */
  onMakeMistakeRecord?: (quotedText: string, problemId: string | null, section: MistakeQuoteSection | null) => void;
  /**
   * 問題の解説内、または保存された質疑応答ノート内（v212〜）で選択したときだけ出す
   * 「付箋メモに追加」（v211〜）。引用と章を受け取り、呼び出し側が付箋メモに
   * 引用カードを作って引き出しを開く。質疑応答ノートからの引用は
   * section.source='chat' で届く。
   */
  onAddSideMemo?: (quotedText: string, problemId: string | null, section: MistakeQuoteSection | null, options?: { requestHelp?: boolean }) => void;
  /**
   * 付箋メモの選択範囲の変更中（v213〜）。true の間、解説内・質疑応答ノート内の
   * 選択で「この範囲に変更」ボタンを出し、選び直した範囲を渡す。
   */
  reselectMode?: boolean;
  onReselectSideMemo?: (quotedText: string, problemId: string | null, section: MistakeQuoteSection | null) => void;
}

interface ExplanationQuoteTarget {
  problemId: string | null;
  sectionIndex: number | null;
  sectionTitle: string | null;
}

/**
 * 現在の選択範囲が問題の解説本文（data-explanation-body）の中なら、その対象を返す。
 * 章は AnalysisSectionsView が付ける data-mistake-section-* 属性から特定する
 * （添削引用の findCorrectionTarget と同じ方式）。特定できなければ章なしで返す。
 */
function findExplanationTarget(): ExplanationQuoteTarget | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let node: Node | null = range.commonAncestorContainer;
  if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
  if (!node) return null;
  const el = node as Element;
  const body = el.closest('[data-explanation-body]');
  if (!body) return null;
  const sec = el.closest('[data-mistake-section-index]');
  let sectionIndex: number | null = null;
  let sectionTitle: string | null = null;
  if (sec) {
    const parsed = Number.parseInt(sec.getAttribute('data-mistake-section-index') || '', 10);
    sectionIndex = Number.isNaN(parsed) ? null : parsed;
    const t = sec.getAttribute('data-mistake-section-title');
    sectionTitle = t ? t : null;
  }
  return { problemId: body.getAttribute('data-problem-id'), sectionIndex, sectionTitle };
}

/**
 * 現在の選択範囲が保存された質疑応答ノート（data-chat-quote）の中なら、その対象を返す（v212〜）。
 * ChatSection が通常表示・拡大表示の両方のメッセージ一覧に付ける。
 */
function findChatTarget(): ExplanationQuoteTarget | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let node: Node | null = range.commonAncestorContainer;
  if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
  if (!node) return null;
  const el = (node as Element).closest('[data-chat-quote]');
  if (!el) return null;
  return { problemId: el.getAttribute('data-problem-id'), sectionIndex: null, sectionTitle: null };
}

/** 選択範囲の前後の表示テキスト（付箋メモの位置特定用、v213〜） */
function captureAnchorContext(): { anchorBefore: string; anchorAfter: string } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let node: Node | null = range.commonAncestorContainer;
  if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
  if (!node) return null;
  const container = (node as Element).closest('[data-explanation-body], [data-chat-quote]');
  if (!container) return null;
  try {
    const beforeRange = document.createRange();
    beforeRange.setStart(container, 0);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    const afterRange = document.createRange();
    afterRange.setStart(range.endContainer, range.endOffset);
    afterRange.setEnd(container, container.childNodes.length);
    return {
      anchorBefore: beforeRange.toString().slice(-80),
      anchorAfter: afterRange.toString().slice(0, 80),
    };
  } catch {
    return null;
  }
}

/** 現在の選択範囲が添削の引用コンテナ（data-correction-quote）の中なら、その対象を返す */
function findCorrectionTarget(): CorrectionQuoteTarget | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let node: Node | null = range.commonAncestorContainer;
  if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
  if (!node) return null;
  const el = (node as Element).closest('[data-correction-quote]');
  if (!el) return null;
  const recordId = el.getAttribute('data-record-id');
  if (!recordId) return null;
  const idxAttr = el.getAttribute('data-section-idx');
  if (idxAttr === null || idxAttr === 'record') return { recordId, sectionIdx: null };
  const parsed = Number.parseInt(idxAttr, 10);
  return { recordId, sectionIdx: Number.isNaN(parsed) ? null : parsed };
}

/** 現在の選択範囲が Muse の文章（data-muse-quote）の中なら、その返信対象を返す */
function findMuseTarget(): MuseQuoteTarget | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let node: Node | null = range.commonAncestorContainer;
  if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
  if (!node) return null;
  const el = (node as Element).closest('[data-muse-quote]');
  if (!el) return null;
  const targetId = el.getAttribute('data-muse-target-id');
  const targetType = el.getAttribute('data-muse-target-type');
  if (!targetId || (targetType !== 'entry' && targetType !== 'comment' && targetType !== 'problemNote')) return null;
  return { targetType, targetId };
}

interface ToolbarPosition {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}

interface ToastMessage {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export default function SelectionQuoteToolbar({
  targetSelector = '#explanation-section, #principles-dictionary-section, [data-quote-container]',
  onAddToProblemMemo,
  onSetQuestionQuote,
  onSetCorrectionQuote,
  onMakeCorrectionMistakeRecord,
  onSetMuseQuote,
  onMakeMistakeRecord,
  onAddSideMemo,
  reselectMode,
  onReselectSideMemo,
}: SelectionQuoteToolbarProps) {
  const [selectedText, setSelectedText] = useState<string>('');
  const [selectedProblemId, setSelectedProblemId] = useState<string | null>(null);
  const [correctionTarget, setCorrectionTarget] = useState<CorrectionQuoteTarget | null>(null);
  const [museTarget, setMuseTarget] = useState<MuseQuoteTarget | null>(null);
  const [explanationTarget, setExplanationTarget] = useState<ExplanationQuoteTarget | null>(null);
  const [chatTarget, setChatTarget] = useState<ExplanationQuoteTarget | null>(null);
  const [anchorContext, setAnchorContext] = useState<{ anchorBefore: string; anchorAfter: string } | null>(null);
  const [position, setPosition] = useState<ToolbarPosition | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  // 質問タイプの選択中（v253〜）: 「助けを呼ぶ」を押した後、Museか外部AIかを選ぶ
  const [choosingQuestionType, setChoosingQuestionType] = useState(false);

  const toolbarRef = useRef<HTMLDivElement>(null);
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isVisibleRef = useRef(false);
  useEffect(() => {
    isVisibleRef.current = isVisible;
  }, [isVisible]);

  const showToast = (message: string, actionLabel?: string, onAction?: () => void) => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    const id = Date.now();
    setToast({ id, message, actionLabel, onAction });
    toastTimeoutRef.current = setTimeout(() => {
      setToast(null);
    }, 2800);
  };

  const closeToolbar = useCallback(() => {
    setIsVisible(false);
    setSelectedText('');
    setSelectedProblemId(null);
    setCorrectionTarget(null);
    setMuseTarget(null);
    setExplanationTarget(null);
    setChatTarget(null);
    setAnchorContext(null);
    setPosition(null);
    setChoosingQuestionType(false);
  }, []);

  const checkTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleSelectionCheck = useCallback(() => {
    if (checkTimeoutRef.current) {
      clearTimeout(checkTimeoutRef.current);
    }
    // Delay slightly to let WebKit/Safari selection settle
    checkTimeoutRef.current = setTimeout(() => {
      if (document.querySelector('.handwritten-canvas-modal') || document.querySelector('.no-touch-callout')) {
        closeToolbar();
        return;
      }
      const { text, rect, problemId } = getSelectedMarkdownWithMath(targetSelector);
      if (!text || text.trim().length === 0 || !rect) {
        closeToolbar();
        return;
      }

      applyCapture(text, rect, problemId);
    }, 40);
  }, [targetSelector, closeToolbar]);

  const applyCapture = (text: string, rect: DOMRect, problemId: string | null) => {
    const toolbarHeight = 44;
    const minMargin = 12;

    let top = rect.top - toolbarHeight - 10;
    let placement: 'top' | 'bottom' = 'top';

    // If near viewport top, display below selection
    if (top < 65) {
      top = rect.bottom + 12;
      placement = 'bottom';
    }

    // Center horizontally and constrain within viewport boundaries
    let left = rect.left + rect.width / 2;
    // スマホ幅ではツールバー自体が画面幅に収まるよう折り返す（v253〜）。
    // 中心の寄せ幅も画面の半分を超えないようにし、左右にはみ出させない
    const halfToolbarWidth = Math.min(230, Math.max(0, window.innerWidth / 2 - minMargin));
    left = Math.max(halfToolbarWidth + minMargin, Math.min(left, window.innerWidth - halfToolbarWidth - minMargin));

    setSelectedText(text);
    setSelectedProblemId(problemId || null);
    setCorrectionTarget(findCorrectionTarget());
    setMuseTarget(findMuseTarget());
    setExplanationTarget(findExplanationTarget());
    setChatTarget(findChatTarget());
    setAnchorContext(captureAnchorContext());
    setPosition({ top, left, placement });
    setIsVisible(true);
  };

  // While the toolbar is visible, keep the captured quote in sync with the live
  // selection. On iOS the user often adjusts the selection handles AFTER the
  // toolbar appears; without this, actions use the stale pre-adjustment capture
  // and the quote loses its (newly extended) front part. Never closes on empty:
  // iOS collapses the range momentarily while a handle is being dragged.
  const refreshCapture = useCallback(() => {
    const { text, rect, problemId } = getSelectedMarkdownWithMath(targetSelector);
    if (!text || text.trim().length === 0 || !rect) {
      return;
    }
    applyCapture(text, rect, problemId);
  }, [targetSelector]);

  // At action time, prefer a fresh read of the live selection over the stored
  // capture; fall back to the stored capture when the tap itself dismissed
  // the selection (common on iOS).
  const resolveActionText = (): { text: string; problemId: string | null } => {
    try {
      const fresh = getSelectedMarkdownWithMath(targetSelector);
      if (fresh.text && fresh.text.trim().length > 0) {
        return { text: fresh.text, problemId: fresh.problemId ?? selectedProblemId };
      }
    } catch (_) {}
    return { text: selectedText, problemId: selectedProblemId };
  };

  // Listen to mouseup, touchend, and selectionchange within the target container
  useEffect(() => {
    const handleMouseUp = (e: MouseEvent) => {
      if (toolbarRef.current && toolbarRef.current.contains(e.target as Node)) {
        return;
      }
      handleSelectionCheck();
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (toolbarRef.current && toolbarRef.current.contains(e.target as Node)) {
        return;
      }
      // On iOS WebKit, touchend fires right before selection finishes adjusting
      setTimeout(() => {
        handleSelectionCheck();
      }, 50);
    };

    const handleMouseDown = (e: MouseEvent) => {
      // If clicking outside toolbar, hide it if selection is gone
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) {
          closeToolbar();
        }
      }
    };

    let selectionChangeTimer: NodeJS.Timeout | null = null;
    const handleSelectionChange = () => {
      if (!isVisibleRef.current) return;
      if (selectionChangeTimer) {
        clearTimeout(selectionChangeTimer);
      }
      selectionChangeTimer = setTimeout(() => {
        if (isVisibleRef.current) {
          refreshCapture();
        }
      }, 120);
    };

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('touchend', handleTouchEnd);
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (selectionChangeTimer) {
        clearTimeout(selectionChangeTimer);
      }
      if (checkTimeoutRef.current) {
        clearTimeout(checkTimeoutRef.current);
      }
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, [handleSelectionCheck, closeToolbar, refreshCapture]);

  // Action: Add to Problem Memo
  const handleAddToProblemMemo = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text, problemId } = resolveActionText();
    if (!text) return;

    onAddToProblemMemo(text, problemId);
    showToast('✅ 問題メモに追加しました');
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Set as Question Quote for External AI
  const handleSetQuestionQuote = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text, problemId } = resolveActionText();
    if (!text) return;

    if (onSetQuestionQuote) {
      onSetQuestionQuote(text, problemId);
    }
    showToast('❓ 疑問箇所に指定しました（質問欄へ移動）');
    window.getSelection()?.removeAllRanges();
    closeToolbar();

    // Scroll smoothly to external AI question section
    setTimeout(() => {
      const chatSection = document.getElementById('external-ai-chat-section');
      if (chatSection) {
        chatSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const inputEl = document.getElementById('external-ai-question-input') as HTMLTextAreaElement | null;
      if (inputEl) {
        inputEl.focus();
      }
    }, 120);
  };

  // Action: Set as Quote for the Correction Q&A (保管庫の添削への質問)
  const handleSetCorrectionQuote = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text } = resolveActionText();
    if (!text || !correctionTarget || !onSetCorrectionQuote) return;

    onSetCorrectionQuote(text, correctionTarget);
    showToast('✂️ 添削への質問に引用しました（質問欄へ移動）');
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Make a Mistake Record from a correction quote （保管庫の添削からミス記録。v193）
  const handleMakeCorrectionMistakeRecord = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text } = resolveActionText();
    if (!text || !correctionTarget || !onMakeCorrectionMistakeRecord) return;

    onMakeCorrectionMistakeRecord(text, correctionTarget);
    showToast('✂️ ミス記録の入力を開きました');
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Quote-reply to a Muse text (Muse の文章の中で選択したときだけ)
  const handleSetMuseQuote = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text } = resolveActionText();
    if (!text || !onSetMuseQuote) return;
    let target: MuseQuoteTarget | null = null;
    try {
      target = findMuseTarget();
    } catch (_) {}
    if (!target) target = museTarget;
    if (!target) return;
    onSetMuseQuote(text, target);
    showToast('✂️ 引用しました（返信欄へ移動）');
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Make a Selected Mistake Record (問題の解説内で選択したときだけ)
  const handleMakeMistakeRecord = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text, problemId } = resolveActionText();
    if (!text || !onMakeMistakeRecord) return;

    // 章の特定は、タップで選択が消えている場合に備えて保存済みキャプチャにもフォールバック
    let target: ExplanationQuoteTarget | null = null;
    let fromChat = false;
    try {
      target = findExplanationTarget();
      if (!target) {
        target = findChatTarget();
        fromChat = !!target;
      }
    } catch (_) {}
    if (!target) {
      target = explanationTarget || chatTarget;
      fromChat = !explanationTarget && !!chatTarget;
    }
    const pid = (target && target.problemId) || problemId || selectedProblemId;
    if (!pid) return;

    onMakeMistakeRecord(
      text,
      pid,
      fromChat
        ? { sectionIndex: null, sectionTitle: '保存された質疑応答ノート', source: 'chat' }
        : target
          ? { sectionIndex: target.sectionIndex, sectionTitle: target.sectionTitle }
          : null
    );
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Add to Side Memo (問題の解説内で選択したときだけ。v211〜)
  const handleAddSideMemo = (e: React.MouseEvent, requestHelp = false) => {
    e.preventDefault();
    e.stopPropagation();
    const { text, problemId } = resolveActionText();
    if (!text || !onAddSideMemo) return;
    let target: ExplanationQuoteTarget | null = null;
    let fromChat = false;
    try {
      target = findExplanationTarget();
      if (!target) {
        target = findChatTarget();
        fromChat = !!target;
      }
    } catch (_) {}
    if (!target) {
      target = explanationTarget || chatTarget;
      fromChat = !explanationTarget && !!chatTarget;
    }
    const pid = (target && target.problemId) || problemId || selectedProblemId;
    if (!pid) return;
    const ctx = captureAnchorContext() || anchorContext;
    onAddSideMemo(
      text,
      pid,
      fromChat
        ? { sectionIndex: null, sectionTitle: '保存された質疑応答ノート', source: 'chat', ...ctx }
        : target
          ? { sectionIndex: target.sectionIndex, sectionTitle: target.sectionTitle, ...ctx }
          : null,
      { requestHelp }
    );
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Reselect Side Memo Range (付箋メモの範囲を変更中だけ。v213〜)
  const handleReselectSideMemo = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text, problemId } = resolveActionText();
    if (!text || !onReselectSideMemo) return;
    let target: ExplanationQuoteTarget | null = null;
    let fromChat = false;
    try {
      target = findExplanationTarget();
      if (!target) {
        target = findChatTarget();
        fromChat = !!target;
      }
    } catch (_) {}
    if (!target) {
      target = explanationTarget || chatTarget;
      fromChat = !explanationTarget && !!chatTarget;
    }
    const pid = (target && target.problemId) || problemId || selectedProblemId;
    if (!pid) return;
    const ctx = captureAnchorContext() || anchorContext;
    onReselectSideMemo(
      text,
      pid,
      fromChat
        ? { sectionIndex: null, sectionTitle: '保存された質疑応答ノート', source: 'chat', ...ctx }
        : target
          ? { sectionIndex: target.sectionIndex, sectionTitle: target.sectionTitle, ...ctx }
          : null
    );
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  // Action: Copy with LaTeX preserved
  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { text } = resolveActionText();
    if (!text) return;

    const success = await copyToClipboard(text);
    if (success) {
      setCopiedSuccess(true);
      showToast('✅ 数式付きでコピーしました');
      setTimeout(() => setCopiedSuccess(false), 1500);
    } else {
      showToast('⚠️ コピーに失敗しました');
    }
    window.getSelection()?.removeAllRanges();
    closeToolbar();
  };

  const isCorrectionContext = !!(correctionTarget && onSetCorrectionQuote);
  const isMuseContext = !!(museTarget && onSetMuseQuote);

  return (
    <>
      {/* Floating Selection Toolbar */}
      {isVisible && position && (
        <div
          ref={toolbarRef}
          id="selection-quote-toolbar"
          style={{
            top: `${position.top}px`,
            left: `${position.left}px`,
            transform: 'translateX(-50%)',
          }}
          className="fixed z-50 animate-in fade-in zoom-in-95 duration-150 flex items-center select-none max-w-[calc(100vw-16px)]"
        >
          <div className="relative flex flex-wrap justify-center items-center max-w-full bg-slate-900/95 backdrop-blur-md text-white p-1.5 rounded-2xl shadow-2xl border border-slate-700/80 gap-1 sm:gap-1.5 text-xs font-semibold">
            
            {/* Pointer arrow */}
            <div
              className={`absolute left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-slate-900/95 border-slate-700/80 rotate-45 ${
                position.placement === 'top'
                  ? 'bottom-[-6px] border-r border-b'
                  : 'top-[-6px] border-l border-t'
              }`}
            />

            {/* Quick Indicator Badge */}
            <div className="hidden sm:flex items-center gap-1 px-2 py-1 text-[11px] text-amber-300 font-extrabold border-r border-slate-700/60 mr-0.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>引用</span>
            </div>

            {/* Correction Q&A Quote (only inside correction containers) */}
            {isCorrectionContext && (
              <button
                type="button"
                id="quote-set-as-correction-question"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleSetCorrectionQuote}
                className="px-2.5 sm:px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="選択した箇所を、その添削への質問の引用にセット"
              >
                <MessageSquare className="w-3.5 h-3.5 text-teal-100" />
                <span>添削への質問に引用</span>
              </button>
            )}

            {/* Correction Mistake Record (only inside per-problem sections, not record-level text; v193) */}
            {isCorrectionContext && onMakeCorrectionMistakeRecord && (correctionTarget?.sectionIdx ?? null) !== null && (
              <button
                type="button"
                id="quote-make-correction-mistake-record"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleMakeCorrectionMistakeRecord}
                className="px-2.5 sm:px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="選択した箇所を、その問題の「ここで間違えた」ミス記録にする（コメント入力が開きます）"
              >
                <Crosshair className="w-3.5 h-3.5 text-rose-200" />
                <span>ミス記録にする</span>
              </button>
            )}

            {/* Muse Quote Reply (only inside Muse texts) */}
            {isMuseContext && (
              <button
                type="button"
                id="quote-set-as-muse-reply"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleSetMuseQuote}
                className="px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="選択した箇所を引用して、その文章へ返信する"
              >
                <MessageSquare className="w-3.5 h-3.5 text-indigo-200" />
                <span>引用して返信</span>
              </button>
            )}

            {!isCorrectionContext && !isMuseContext && (
              <>
            {/* Button 0a: Reselect Side Memo Range（範囲を変更中だけ。v213〜） */}
            {reselectMode && onReselectSideMemo && (explanationTarget || chatTarget) && (
              <button
                type="button"
                id="quote-reselect-side-memo"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleReselectSideMemo}
                className="px-2.5 sm:px-3 py-1.5 bg-teal-500 hover:bg-teal-400 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-black ring-2 ring-teal-300"
                title="付箋メモの引用範囲をこの選択に変更する"
              >
                <NotebookPen className="w-3.5 h-3.5 text-teal-50" />
                <span>この範囲に変更</span>
              </button>
            )}

            {/* Button 0: 助けを呼ぶ（解説内・質疑応答ノート内。v253〜）。
                押すと質問タイプ（Museに聞く／外部AIに聞く）を選ぶ画面になる */}
            {onAddSideMemo && onSetQuestionQuote && (explanationTarget || chatTarget) && !choosingQuestionType && (
              <button
                type="button"
                id="quote-call-help"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setChoosingQuestionType(true); }}
                className="px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="この箇所について質問する（Museに聞くか外部AIに聞くかを選べます）"
              >
                <HelpCircle className="w-3.5 h-3.5 text-indigo-200" />
                <span>助けを呼ぶ</span>
              </button>
            )}
            {choosingQuestionType && (explanationTarget || chatTarget) && (
              <>
                <span className="px-1.5 py-1 text-[11px] font-extrabold text-slate-200 whitespace-nowrap">どちらに聞く？</span>
                <button
                  type="button"
                  id="quote-ask-claude"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => handleAddSideMemo(e, true)}
                  className="px-2.5 sm:px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                  title="付箋メモにして、夜の巡回で巡回のMuseに返信してもらう"
                >
                  <NotebookPen className="w-3.5 h-3.5 text-teal-100" />
                  <span>Museに聞く（後で）</span>
                </button>
                <button
                  type="button"
                  id="quote-ask-external"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleSetQuestionQuote}
                  className="px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                  title="外部AIへの質問欄にこの箇所をセットして、今聞く"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-indigo-200" />
                  <span>外部AIに聞く（今）</span>
                </button>
                <button
                  type="button"
                  id="quote-ask-cancel"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setChoosingQuestionType(false); }}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl flex items-center transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <span>やめる</span>
                </button>
              </>
            )}

            {/* Button 0b: Set as Question Quote for External AI（解説外の選択では従来通り） */}
            {onSetQuestionQuote && !(explanationTarget || chatTarget) && (
              <button
                type="button"
                id="quote-set-as-question"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleSetQuestionQuote}
                className="px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="選択した箇所を疑問点として外部AI質問欄にセット"
              >
                <HelpCircle className="w-3.5 h-3.5 text-indigo-200" />
                <span>疑問箇所として質問</span>
              </button>
            )}

            {/* Button 1: Add to current problem's memo */}
            {!choosingQuestionType && (<button
              type="button"
              id="quote-add-to-problem-memo"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAddToProblemMemo}
              className="px-2.5 sm:px-3 py-1.5 bg-blue-600/90 hover:bg-blue-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap"
              title="この問題の着眼点・思考メモの末尾に引用追記"
            >
              <PenLine className="w-3.5 h-3.5 text-blue-200" />
              <span>問題メモに追加</span>
            </button>)}

            {/* Button 2: Make a Mistake Record（旧「経験則ノートに追加」の位置。
                問題の解説内・質疑応答ノート内で選択したときだけ出す） */}
            {onMakeMistakeRecord && (explanationTarget || chatTarget) && !choosingQuestionType && (
              <button
                type="button"
                id="quote-make-mistake-record"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleMakeMistakeRecord}
                className="px-2.5 sm:px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="選択した箇所を「ここで間違えた」ミス記録にする（コメント入力が開きます）"
              >
                <Crosshair className="w-3.5 h-3.5 text-rose-200" />
                <span>ミス記録にする</span>
              </button>
            )}

            {/* Button 2b: Add to Side Memo（解説内・質疑応答ノート内で選択したときだけ。v211〜） */}
            {onAddSideMemo && (explanationTarget || chatTarget) && !onSetQuestionQuote && (
              <button
                type="button"
                id="quote-add-side-memo"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleAddSideMemo}
                className="px-2.5 sm:px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap font-bold"
                title="選択した箇所に付箋メモを付ける（段落の直後に差し込まれます）"
              >
                <NotebookPen className="w-3.5 h-3.5 text-teal-100" />
                <span>付箋メモに追加</span>
              </button>
            )}

              </>
            )}

            {/* Button 3: Copy text with LaTeX formatted */}
            {!choosingQuestionType && (<button
              type="button"
              id="quote-copy-latex"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleCopy}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
              title="数式を $...$ のままクリップボードにコピー"
            >
              {copiedSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">済</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>コピー</span>
                </>
              )}
            </button>)}
          </div>
        </div>
      )}

      {/* Floating Toast Feedback */}
      {toast && (
        <div 
          id="selection-quote-toast"
          className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-bottom-3 duration-200 flex items-center gap-3 bg-slate-950/95 text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-slate-800 text-xs font-semibold backdrop-blur-md max-w-[calc(100vw-16px)]"
        >
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-lg flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
            >
              <span>{toast.actionLabel}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </>
  );
}
