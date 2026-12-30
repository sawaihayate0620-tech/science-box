/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useCallback, memo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  Sparkles, 
  Layers, 
  Search, 
  X, 
  CheckCircle2, 
  RotateCcw, 
  Shuffle, 
  Star, 
  Plus, 
  Edit3, 
  Trash2, 
  ArrowLeft, 
  ArrowRight, 
  Lightbulb, 
  AlertTriangle, 
  Target, 
  RotateCw, 
  FileText,
  CheckSquare,
  Square,
  AlertCircle,
  Eye,
  Columns,
  Tag,
  Check
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { TriggerCard } from '../types';
import { RenderMarkdown } from '../lib/math';
import { getTriggerCardTags, serializeProblemFields } from '../lib/tagUtils';
import { extractIfThenFromText, composeIfThenMarkdown } from '../lib/principleExtractor';
import MultiSelectTagPicker from './MultiSelectTagPicker';
import { SearchInputBar } from './SearchInputBar';

interface TriggerCardTabProps {
  cards: TriggerCard[];
  tags?: string[];
  onAddCard: (card: Omit<TriggerCard, 'id' | 'createdAt' | 'updatedAt'>) => TriggerCard;
  onUpdateCard: (card: TriggerCard) => void;
  onDeleteCard: (cardId: string) => void;
  onToggleMastered: (cardId: string, forcedValue?: boolean) => void;
  onResetToInitial: () => void;
}

export const TRIGGER_CARD_MODE_STORAGE_KEY = 'science_trigger_card_mode';
export const TRIGGER_CARD_CAT_STORAGE_KEY = 'science_trigger_card_category';
export const TRIGGER_CARD_SEARCH_STORAGE_KEY = 'science_trigger_card_search';

const DEFAULT_PROBLEM_TAGS = [
  '確率',
  '微積分',
  '整数',
  '数列',
  '極限',
  '極限・微積分',
  'ベクトル',
  '二次曲線',
  '複素数平面',
  'その他'
];

const QUICK_TRIGGER_CHIPS = [
  '2変数が動く最大・最小',
  '正の実数条件＋逆数の和',
  '否定命題（〜でない）',
  '積の項が混在する整数方程式',
  '試行をn回繰り返す確率',
  'すべての実数xで成立',
  '一般項が求まらない極限',
  '点Pが直線上にある'
];

const QUICK_ACTION_CHIPS = [
  'まず1文字固定（予選決勝法）',
  '相加・相乗平均の大小関係を疑え',
  '迷わず「背理法」で矛盾を突け',
  '(式)(式) = (整数) に因数分解',
  '状態遷移図を描いて確率漸化式',
  '最小値 ≧ 0 の問題へすり替えろ',
  'はさみうちの原理を狙え'
];

export default memo(function TriggerCardTab({
  cards,
  tags,
  onAddCard,
  onUpdateCard,
  onDeleteCard,
  onToggleMastered,
  onResetToInitial
}: TriggerCardTabProps) {
  // Available tags unified with problem explanation tags
  const availableTags = useMemo(() => {
    if (tags && tags.length > 0) {
      return tags;
    }
    return DEFAULT_PROBLEM_TAGS;
  }, [tags]);

  // All distinct categories for the top filter bar (problem tags + any extra tags from existing cards)
  const allCategories = useMemo(() => {
    const set = new Set<string>(['すべて']);
    // Add official problem tags
    for (const t of availableTags) {
      set.add(t);
    }
    // Also include any custom tags from existing trigger cards
    for (const card of cards) {
      const cardTags = getTriggerCardTags(card);
      for (const t of cardTags) {
        set.add(t);
      }
    }
    return Array.from(set);
  }, [availableTags, cards]);

  // Mode: 'flashcard' (Interactive 1-by-1 drill) vs 'cheatsheet' (Full catalog table/grid)
  const [mode, setMode] = useState<'flashcard' | 'cheatsheet'>(() => {
    try {
      const saved = sessionStorage.getItem(TRIGGER_CARD_MODE_STORAGE_KEY);
      if (saved === 'flashcard' || saved === 'cheatsheet') return saved;
    } catch (_) {}
    return 'flashcard';
  });

  const handleSetMode = (newMode: 'flashcard' | 'cheatsheet') => {
    setMode(newMode);
    try {
      sessionStorage.setItem(TRIGGER_CARD_MODE_STORAGE_KEY, newMode);
    } catch (_) {}
  };

  // Selected Category filter
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(TRIGGER_CARD_CAT_STORAGE_KEY);
      if (saved) return saved;
    } catch (_) {}
    return 'すべて';
  });

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory(cat);
    try {
      sessionStorage.setItem(TRIGGER_CARD_CAT_STORAGE_KEY, cat);
    } catch (_) {}
  };

  // Search Query for Cheatsheet mode (Executed only on Search Button or Enter)
  const [appliedSearchQuery, setAppliedSearchQuery] = useState<string>(() => {
    try {
      return sessionStorage.getItem(TRIGGER_CARD_SEARCH_STORAGE_KEY) || '';
    } catch (_) {}
    return '';
  });

  const handleExecuteSearch = (val: string) => {
    const trimmed = val.trim();
    setAppliedSearchQuery(trimmed);
    try {
      if (trimmed) {
        sessionStorage.setItem(TRIGGER_CARD_SEARCH_STORAGE_KEY, trimmed);
      } else {
        sessionStorage.removeItem(TRIGGER_CARD_SEARCH_STORAGE_KEY);
      }
    } catch (_) {}
  };

  const handleClearSearch = () => {
    setAppliedSearchQuery('');
    try {
      sessionStorage.removeItem(TRIGGER_CARD_SEARCH_STORAGE_KEY);
    } catch (_) {}
  };

  // Flashcard Filters & Options
  const [isOnlyUnmastered, setIsOnlyUnmastered] = useState<boolean>(false);
  const [isShuffled, setIsShuffled] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(false);

  // Edit / Create Card Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingCard, setEditingCard] = useState<TriggerCard | null>(null);
  const [formTags, setFormTags] = useState<string[]>(['微積分']);
  const [formTrigger, setFormTrigger] = useState<string>('');
  const [formAction, setFormAction] = useState<string>('');
  const [formTrap, setFormTrap] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [editorViewMode, setEditorViewMode] = useState<'edit' | 'split' | 'preview'>('edit');
  const [editorInputType, setEditorInputType] = useState<'structured' | 'free'>('structured');
  const [freeMarkdownText, setFreeMarkdownText] = useState<string>('');
  const [customTagInput, setCustomTagInput] = useState<string>('');

  const handleSwitchInputType = (type: 'structured' | 'free') => {
    if (type === 'free') {
      const md = composeIfThenMarkdown({
        trigger: formTrigger,
        action: formAction,
        pitfall: formTrap,
      });
      setFreeMarkdownText(md);
    } else {
      if (freeMarkdownText.trim()) {
        const slots = extractIfThenFromText(freeMarkdownText);
        setFormTrigger(slots.trigger || freeMarkdownText.trim());
        setFormAction(slots.action);
        setFormTrap(slots.pitfall);
      }
    }
    setEditorInputType(type);
  };

  const handleAddCustomTag = () => {
    const trimmed = customTagInput.trim();
    if (!trimmed) return;
    if (formTags.includes(trimmed)) {
      setCustomTagInput('');
      return;
    }
    if (formTags.length >= 3) {
      setFormError('選択できる分野タグは最大3つまでです');
      return;
    }
    setFormTags((prev) => [...prev, trimmed]);
    setCustomTagInput('');
    setFormError('');
  };

  const handleRemoveFormTag = (tagToRemove: string) => {
    setFormTags((prev) => prev.filter((t) => t !== tagToRemove));
    if (formError) setFormError('');
  };

  // Category counts (counting how many cards contain each tag)
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { すべて: cards.length };
    for (const cat of allCategories) {
      if (cat !== 'すべて') counts[cat] = 0;
    }
    for (const card of cards) {
      const cardTags = getTriggerCardTags(card);
      for (const t of cardTags) {
        counts[t] = (counts[t] || 0) + 1;
      }
    }
    return counts;
  }, [cards, allCategories]);

  // Filtered Cards for Flashcard / Cheatsheet
  const filteredCards = useMemo(() => {
    return cards.filter((card) => {
      // Category filter (matches if ANY of the card's tags match the selected category)
      if (selectedCategory !== 'すべて') {
        const cardTags = getTriggerCardTags(card);
        if (!cardTags.includes(selectedCategory)) {
          return false;
        }
      }
      // Unmastered filter (for flashcard)
      if (mode === 'flashcard' && isOnlyUnmastered && card.mastered) {
        return false;
      }
      // Search filter (for cheatsheet - executed only on search button or Enter)
      if (appliedSearchQuery.trim()) {
        const q = appliedSearchQuery.toLowerCase().trim();
        const cardTags = getTriggerCardTags(card);
        const matchTrigger = card.trigger.toLowerCase().includes(q);
        const matchAction = card.action.toLowerCase().includes(q);
        const matchTrap = card.trap?.toLowerCase().includes(q) ?? false;
        const matchTags = cardTags.some(t => t.toLowerCase().includes(q));
        if (!matchTrigger && !matchAction && !matchTrap && !matchTags) {
          return false;
        }
      }
      return true;
    });
  }, [cards, selectedCategory, mode, isOnlyUnmastered, appliedSearchQuery]);

  // Flashcard active queue (optionally shuffled)
  const flashcardQueue = useMemo(() => {
    if (!isShuffled) return filteredCards;
    const arr = [...filteredCards];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, [filteredCards, isShuffled]);

  // Ensure currentIndex stays within bounds
  useEffect(() => {
    if (currentIndex >= flashcardQueue.length) {
      setCurrentIndex(Math.max(0, flashcardQueue.length - 1));
    }
    setIsFlipped(false);
  }, [flashcardQueue.length, currentIndex]);

  const currentCard: TriggerCard | undefined = flashcardQueue[currentIndex];

  // Total mastered stats
  const totalMasteredCount = useMemo(() => {
    return cards.filter((c) => c.mastered).length;
  }, [cards]);

  const masteredPercentage = cards.length > 0 
    ? Math.round((totalMasteredCount / cards.length) * 100) 
    : 0;

  // Flashcard Navigation Handlers
  const handleNextCard = useCallback(() => {
    if (flashcardQueue.length === 0) return;
    setIsFlipped(false);
    setCurrentIndex((prev) => (prev + 1) % flashcardQueue.length);
  }, [flashcardQueue.length]);

  const handlePrevCard = useCallback(() => {
    if (flashcardQueue.length === 0) return;
    setIsFlipped(false);
    setCurrentIndex((prev) => (prev - 1 + flashcardQueue.length) % flashcardQueue.length);
  }, [flashcardQueue.length]);

  const handleMarkMastered = useCallback((isMastered: boolean) => {
    if (!currentCard) return;
    onToggleMastered(currentCard.id, isMastered);
    setTimeout(() => {
      handleNextCard();
    }, 150);
  }, [currentCard, onToggleMastered, handleNextCard]);

  // Global Keyboard Shortcuts for Flashcard Mode
  useEffect(() => {
    if (mode !== 'flashcard' || isModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'ArrowRight' || e.key === '2') {
        e.preventDefault();
        handleMarkMastered(true);
      } else if (e.key === 'ArrowLeft' || e.key === '1') {
        e.preventDefault();
        handleMarkMastered(false);
      } else if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        handleNextCard();
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        handlePrevCard();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, isModalOpen, handleMarkMastered, handleNextCard, handlePrevCard]);

  // Modal Open Handlers
  const handleOpenCreateModal = () => {
    setEditingCard(null);
    const initialTags = selectedCategory !== 'すべて' 
      ? [selectedCategory] 
      : (availableTags.length > 0 ? [availableTags[0]] : ['微積分']);
    setFormTags(initialTags);
    setFormTrigger('');
    setFormAction('');
    setFormTrap('');
    setFreeMarkdownText('');
    setEditorInputType('structured');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (card: TriggerCard) => {
    setEditingCard(card);
    setFormTags(getTriggerCardTags(card));
    setFormTrigger(card.trigger || '');
    setFormAction(card.action || '');
    setFormTrap(card.trap || '');
    setFreeMarkdownText(composeIfThenMarkdown({
      trigger: card.trigger || '',
      action: card.action || '',
      pitfall: card.trap || '',
    }));
    setEditorInputType('structured');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleToggleFormTag = (tag: string) => {
    if (formTags.includes(tag)) {
      if (formTags.length === 1) {
        setFormError('少なくとも1つの分野タグを選択してください');
        return;
      }
      setFormTags(formTags.filter(t => t !== tag));
      setFormError('');
    } else {
      if (formTags.length >= 3) {
        setFormError('分野タグは最大3つまで選択できます');
        return;
      }
      setFormTags([...formTags, tag]);
      setFormError('');
    }
  };

  const handleSaveModalForm = () => {
    let finalTrigger = formTrigger.trim();
    let finalAction = formAction.trim();
    let finalTrap = formTrap.trim();

    if (editorInputType === 'free') {
      if (!freeMarkdownText.trim()) {
        setFormError('Markdown本文を入力または貼り付けてください');
        return;
      }
      const slots = extractIfThenFromText(freeMarkdownText);
      finalTrigger = slots.trigger.trim() || freeMarkdownText.trim();
      finalAction = slots.action.trim() || '（詳細は問題文・解説参照）';
      finalTrap = slots.pitfall.trim();
    } else {
      if (!finalTrigger) {
        setFormError('「問題文のサイン・条件（オモテ面）」を入力してください');
        return;
      }
      if (!finalAction) {
        setFormError('「取るべき初手・鉄則（ウラ面）」を入力してください');
        return;
      }
    }

    const finalTags = formTags.length > 0 ? formTags.slice(0, 3) : ['その他'];
    const finalSerializedCategory = serializeProblemFields(finalTags);

    if (editingCard) {
      onUpdateCard({
        ...editingCard,
        category: finalSerializedCategory,
        categories: finalTags,
        trigger: finalTrigger,
        action: finalAction,
        trap: finalTrap || undefined
      });
    } else {
      onAddCard({
        category: finalSerializedCategory,
        categories: finalTags,
        trigger: finalTrigger,
        action: finalAction,
        trap: finalTrap || undefined,
        mastered: false
      });
    }

    setIsModalOpen(false);
  };

  return (
    <div className="flex-1 w-full p-3 sm:p-5 md:p-6 flex flex-col gap-4 min-h-[calc(100vh-80px)]">
      {/* 1. Header Banner & Mode Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <PixelIcon name="triggerCards" size={24} tile />
          <h2 className="text-base font-black text-slate-900 tracking-tight truncate">初手トリガー単語帳</h2>
          <span className="text-xs font-bold text-slate-500 shrink-0">
            全{cards.length}枚 ・ 習得済み{totalMasteredCount}枚（{masteredPercentage}%）
          </span>
        </div>

        {/* Mode Switcher & Actions */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end flex-wrap">
          {/* Mode Switcher Pills */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-bold">
            <button
              type="button"
              onClick={() => handleSetMode('flashcard')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                mode === 'flashcard'
                  ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>🎴 カード演習</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetMode('cheatsheet')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                mode === 'cheatsheet'
                  ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>📑 一覧チートシート</span>
            </button>
          </div>

          {/* New Card Button */}
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新規カード作成</span>
          </button>
        </div>
      </div>

      {/* 2. Unified Category Filter Pills */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-2.5 sm:p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-extrabold text-slate-700 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-blue-600" />
            <span>分野タグで絞り込み（問題解説タグと連動）</span>
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-500">
              全 {cards.length} 枚中 / 習得済み: {totalMasteredCount} 枚（{masteredPercentage}%）
            </span>
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
          {allCategories.map((cat) => {
            const count = categoryCounts[cat] || 0;
            if (cat !== 'すべて' && count === 0 && !availableTags.includes(cat)) return null;
            const isSelected = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleSelectCategory(cat)}
                className={`px-3 py-1 rounded-lg font-bold shrink-0 transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                <span>{cat}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. MODE A: FLASHCARD EXERCISE MODE (フラッシュカード演習) */}
      {mode === 'flashcard' && (
        <div className="flex-1 flex flex-col gap-4">
          {/* Flashcard Header Controls: Progress & Toggles */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            {/* Progress counter & bar */}
            <div className="flex items-center gap-3 min-w-[200px] flex-1">
              <span className="text-xs font-black text-slate-800 shrink-0 font-mono">
                {flashcardQueue.length > 0 ? `${currentIndex + 1} / ${flashcardQueue.length} 枚` : '0 / 0 枚'}
              </span>
              <div className="flex-1 max-w-xs h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                <div 
                  className="h-full bg-blue-500 transition-all duration-300 rounded-full"
                  style={{ 
                    width: flashcardQueue.length > 0 ? `${((currentIndex + 1) / flashcardQueue.length) * 100}%` : '0%' 
                  }}
                />
              </div>
            </div>

            {/* Drill Options: Shuffle & Weak Only */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setIsShuffled((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  isShuffled
                    ? 'bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs font-extrabold'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
                title="出題順をシャッフル"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>シャッフル</span>
              </button>

              <button
                type="button"
                onClick={() => setIsOnlyUnmastered((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  isOnlyUnmastered
                    ? 'bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs font-extrabold'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
                title="未習得（まだ）のカードのみを出題"
              >
                <Star className={`w-3.5 h-3.5 ${isOnlyUnmastered ? 'fill-rose-500 text-rose-600' : ''}`} />
                <span>苦手（未習得）のみ</span>
              </button>
            </div>
          </div>

          {/* Flashcard Body */}
          {flashcardQueue.length === 0 ? (
            <div className="flex-1 bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-8 text-center flex flex-col items-center justify-center space-y-3 min-h-[360px]">
              <Sparkles className="w-12 h-12 text-amber-400 animate-pulse" />
              <h3 className="text-base font-extrabold text-slate-800">
                該当するトリガーカードがありません
              </h3>
              <p className="text-xs text-slate-500 max-w-sm">
                {isOnlyUnmastered 
                  ? '🎉 素晴らしい！この条件のカードはすべて習得済みです！' 
                  : '条件に一致するカードがありません。分野フィルターを変更するか、新規作成してください。'}
              </p>
              <div className="flex items-center gap-2 pt-2">
                {isOnlyUnmastered && (
                  <button
                    type="button"
                    onClick={() => setIsOnlyUnmastered(false)}
                    className="px-3.5 py-1.5 bg-blue-600 text-white font-bold text-xs rounded-xl hover:bg-blue-700 transition-colors cursor-pointer"
                  >
                    全カードを表示
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenCreateModal}
                  className="px-3.5 py-1.5 bg-slate-100 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  ＋ 新規カード作成
                </button>
              </div>
            </div>
          ) : currentCard ? (
            <div className="flex flex-col items-center gap-4">
              {/* The Central Large Flashcard */}
              <div 
                onClick={() => setIsFlipped((prev) => !prev)}
                className={`w-full min-h-[320px] sm:min-h-[360px] bg-white rounded-3xl border-2 transition-all duration-300 shadow-md p-6 sm:p-8 flex flex-col justify-between relative cursor-pointer group select-none ${
                  isFlipped 
                    ? 'border-indigo-400 bg-gradient-to-b from-indigo-50/30 to-white ring-2 ring-indigo-300/30' 
                    : 'border-slate-300/90 hover:border-blue-400 hover:shadow-lg'
                }`}
              >
                {/* Card Top: Multi-Tags Badges (up to 3) & Mastered Status */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {getTriggerCardTags(currentCard).map((tag, tIdx) => (
                      <span key={tIdx} className="text-xs font-black bg-blue-50 text-blue-700 border border-blue-200/80 px-2.5 py-0.5 rounded-lg shadow-2xs">
                        {tag}
                      </span>
                    ))}
                    <span className="text-[11px] font-bold text-slate-500 ml-1">
                      {isFlipped ? '💎 【ウラ面: 初手・鉄則】' : '🎯 【オモテ面: 条件サイン】'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {currentCard.mastered ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>習得済み</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-md">
                        <span>未習得（要復習）</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Center: Content */}
                <div className="my-auto py-6 flex flex-col justify-center">
                  {!isFlipped ? (
                    /* FRONT: Trigger */
                    <div className="space-y-4 text-center">
                      <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-amber-100 text-amber-700 mx-auto">
                        <Target className="w-5 h-5" />
                      </div>
                      <div className="text-lg sm:text-xl md:text-2xl font-black text-slate-900 leading-snug break-words whitespace-normal font-sans">
                        <RenderMarkdown text={currentCard.trigger} />
                      </div>
                      <p className="text-xs text-slate-500 font-bold tracking-wider">
                        👆 タップまたは Spaceキーで初手・鉄則を表示
                      </p>
                    </div>
                  ) : (
                    /* BACK: Action & Trap */
                    <div className="space-y-4 text-left">
                      {/* Action Box */}
                      <div className="bg-blue-50/70 border border-blue-200/60 p-4 rounded-2xl shadow-2xs space-y-1.5">
                        <div>
                          <span className="inline-flex items-center gap-1.5 bg-blue-600 text-white font-black text-xs uppercase tracking-wider px-2 py-1 rounded-md">
                            <Lightbulb className="w-4 h-4 shrink-0" />
                            <span>💎 取るべき初手・鉄則（Action）</span>
                          </span>
                        </div>
                        <div className="text-sm sm:text-base font-extrabold text-blue-950 leading-relaxed break-words whitespace-normal font-sans">
                          <RenderMarkdown text={currentCard.action} />
                        </div>
                      </div>

                      {/* Trap Box (if present) */}
                      {currentCard.trap && (
                        <div className="bg-rose-50/70 border border-rose-200/60 p-3.5 rounded-2xl shadow-2xs space-y-1">
                          <div>
                          <span className="inline-flex items-center gap-1.5 bg-rose-500 text-white font-black text-xs uppercase tracking-wider px-2 py-1 rounded-md">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>⚠️ やってはいけない悪手・落とし穴（Trap）</span>
                          </span>
                        </div>
                          <div className="text-xs sm:text-sm font-bold text-rose-950 leading-relaxed break-words whitespace-normal font-sans">
                            <RenderMarkdown text={currentCard.trap} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Bottom Hint & Flip Toggle */}
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                  <span className="hidden sm:inline">
                    ショートカット: [Space] めくる / [← 1] まだ / [→ 2] 覚えた
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFlipped((prev) => !prev);
                    }}
                    className="ml-auto text-blue-600 font-black flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>{isFlipped ? 'オモテ面に戻す' : 'ウラ面を見る'}</span>
                  </button>
                </div>
              </div>

              {/* Flashcard Action Buttons (Under the Card) */}
              <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {/* Prev Button */}
                <button
                  type="button"
                  onClick={handlePrevCard}
                  className="px-3 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>前のカード</span>
                </button>

                {/* Mark as Not Mastered */}
                <button
                  type="button"
                  onClick={() => handleMarkMastered(false)}
                  className="px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
                  title="未習得としてマークして次へ（キー: ← または 1）"
                >
                  <X className="w-4 h-4 text-rose-600" />
                  <span>😣 まだ（要復習）</span>
                </button>

                {/* Mark as Mastered */}
                <button
                  type="button"
                  onClick={() => handleMarkMastered(true)}
                  className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-black shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
                  title="習得済みとしてマークして次へ（キー: → または 2）"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>😄 覚えた（習得）</span>
                </button>

                {/* Next Button */}
                <button
                  type="button"
                  onClick={handleNextCard}
                  className="px-3 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
                >
                  <span>次のカード</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* 4. MODE B: CHEATSHEET CATALOG MODE (一覧チートシート) */}
      {mode === 'cheatsheet' && (
        <div className="flex-1 flex flex-col gap-3">
          {/* Quick Search & Summary */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 min-w-[240px]">
              <SearchInputBar
                value={appliedSearchQuery}
                placeholder="サイン、初手、落とし穴、分野タグで検索 (Enterで確定)..."
                size="sm"
                onSearch={handleExecuteSearch}
                onClear={handleClearSearch}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500">
                該当: {filteredCards.length} 件
              </span>
              <button
                type="button"
                onClick={async () => {
                  if (
                    await confirmDialog(
                      '定石カードを初期サンプル10枚に戻しますか？\n今あるカードはすべて置き換えられます。'
                    )
                  ) {
                    onResetToInitial();
                  }
                }}
                className="text-[11px] text-slate-500 hover:text-slate-800 font-bold bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                title="初期の定石サンプル10枚を再ロード"
              >
                <RotateCcw className="w-3 h-3 inline mr-1" />
                サンプル初期化
              </button>
            </div>
          </div>

          {/* Cards List: Full text, beautiful card format */}
          {filteredCards.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-500">該当するトリガーカードがありません</p>
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className="text-xs text-blue-600 hover:underline font-extrabold"
              >
                ＋ 新しいカードを登録する
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCards.map((card) => {
                const cardTags = getTriggerCardTags(card);
                return (
                  <div
                    key={card.id}
                    className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all p-4 sm:p-5 flex flex-col gap-3 group"
                  >
                    {/* Card Header: Multi-Tags & Mastered Switch & Edit Actions */}
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {cardTags.map((tag, tIdx) => (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={() => handleSelectCategory(tag)}
                              className="text-xs font-black bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 px-2.5 py-0.5 rounded-lg shadow-2xs transition-colors cursor-pointer"
                              title={`タグ「${tag}」で絞り込み`}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleMastered(card.id)}
                          className={`text-[11px] font-extrabold px-2 py-0.5 rounded-lg border transition-all flex items-center gap-1 cursor-pointer ${
                            card.mastered
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {card.mastered ? (
                            <>
                              <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                              <span>習得済み</span>
                            </>
                          ) : (
                            <>
                              <Square className="w-3.5 h-3.5 text-slate-500" />
                              <span>未習得（タップで切替）</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(card)}
                          className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          title="カードを編集" aria-label="カードを編集"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmDialog({ message: 'このトリガーカードを削除しますか？', confirmText: '削除する', danger: true })) {
                              onDeleteCard(card.id);
                            }
                          }}
                          className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="カードを削除" aria-label="カードを削除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 1. Trigger (サイン・条件) */}
                    <div className="space-y-1">
                      <div className="flex items-center gap-1 text-[11px] font-black text-slate-500">
                        <Target className="w-3.5 h-3.5 text-amber-500" />
                        <span>🎯 【問題文のサイン・条件】</span>
                      </div>
                      <div className="text-sm sm:text-base font-black text-slate-900 leading-snug break-words whitespace-normal font-sans">
                        <RenderMarkdown text={card.trigger} />
                      </div>
                    </div>

                    {/* 2. Action (取るべき初手・鉄則) */}
                    <div className="bg-blue-50/70 border border-blue-200/60 p-3.5 rounded-xl space-y-1">
                      <div>
                        <span className="inline-flex items-center gap-1 bg-blue-600 text-white text-[11px] font-black px-2 py-1 rounded-md">
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>💎 【取るべき初手・鉄則】</span>
                        </span>
                      </div>
                      <div className="text-xs sm:text-sm font-extrabold text-blue-950 leading-relaxed break-words whitespace-normal font-sans">
                        <RenderMarkdown text={card.action} />
                      </div>
                    </div>

                    {/* 3. Trap (悪手・落とし穴) (if exists) */}
                    {card.trap && (
                      <div className="bg-rose-50/60 border border-rose-200/50 p-3 rounded-xl space-y-1">
                        <div>
                        <span className="inline-flex items-center gap-1 bg-rose-500 text-white text-[11px] font-black px-2 py-1 rounded-md">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>⚠️ 【悪手・落とし穴】</span>
                        </span>
                      </div>
                        <div className="text-xs font-bold text-rose-950 leading-relaxed break-words whitespace-normal font-sans">
                          <RenderMarkdown text={card.trap} />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 5. CREATE / EDIT TRIGGER CARD MODAL (Up to 3 Tags, View Mode Switcher, Live Preview) */}
      {isModalOpen && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fadeIn"
          role="dialog"
          aria-modal="true"
        >
          <div 
            className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full p-4 sm:p-6 space-y-4 my-auto relative max-h-[92vh] overflow-y-auto custom-scrollbar transition-all ${
              editorViewMode === 'split' ? 'max-w-5xl' : 'max-w-2xl'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between border-b border-slate-100 pb-3 gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  {editingCard ? <Edit3 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    {editingCard ? 'トリガーカードの編集' : '新規トリガーカード作成'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    問題文のサイン（If）と初手鉄則（Then）を登録
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* View Mode Switcher (入力 / 分割 / プレビュー) */}
                <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setEditorViewMode('edit')}
                    className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 cursor-pointer text-xs ${
                      editorViewMode === 'edit'
                        ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>入力</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorViewMode('split')}
                    className={`px-2.5 py-1 rounded-md transition-all hidden md:flex items-center gap-1 cursor-pointer text-xs ${
                      editorViewMode === 'split'
                        ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Columns className="w-3 h-3" />
                    <span>分割</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorViewMode('preview')}
                    className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 cursor-pointer text-xs ${
                      editorViewMode === 'preview'
                        ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>プレビュー</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                 aria-label="閉じる">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Error notice */}
            {formError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Modal Body: Split or Single Column */}
            <div className={`grid gap-4 ${editorViewMode === 'split' ? 'grid-cols-1 md:grid-cols-12' : 'grid-cols-1'}`}>
              {/* Left Column: Form Fields */}
              <div className={`${
                editorViewMode === 'preview'
                  ? 'hidden'
                  : editorViewMode === 'split'
                  ? 'md:col-span-6'
                  : 'w-full'
              } space-y-3.5`}>
                
                {/* Category / Tag Selector (CrossNote Style with Badges, Quick Pills, Custom Tag) */}
                <div className="space-y-2 bg-slate-50/80 p-3 sm:p-3.5 rounded-xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-blue-600" />
                      <span className="font-extrabold text-slate-700">分野タグ（最大3つまで選択）:</span>
                      <span className="text-[11px] font-bold text-slate-500">
                        {formTags.length}/3 選択中
                      </span>
                    </div>
                  </div>

                  {/* Selected Tag Badges Strip with Delete button */}
                  <div className="flex flex-wrap items-center gap-1.5 min-h-[26px]">
                    {formTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 bg-blue-600 text-white rounded-lg text-xs font-black shadow-2xs"
                      >
                        <span>{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveFormTag(tag)}
                          className="p-0.5 hover:bg-blue-700 rounded-full transition-colors cursor-pointer"
                          title={`${tag}を解除`} aria-label={`${tag}を解除`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    {formTags.length === 0 && (
                      <span className="text-xs text-rose-500 italic py-0.5">※ タグを最低1つ選択してください</span>
                    )}
                  </div>

                  {/* Quick-toggle Pills + Custom Tag Input */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/60">
                    <span className="text-[11px] font-bold text-slate-500 mr-0.5">クイック選択:</span>
                    {['微積分', '確率', '整数', '数列', '極限', 'ベクトル', '不等式・証明', '二次曲線', '複素数平面', '全般'].map((cat) => {
                      const isSelected = formTags.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => handleToggleFormTag(cat)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                            isSelected
                              ? 'bg-blue-600 text-white shadow-2xs font-black'
                              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 hover:border-slate-300'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          <span>{cat}</span>
                        </button>
                      );
                    })}

                    {/* Custom Tag Input */}
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={customTagInput}
                        onChange={(e) => setCustomTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomTag();
                          }
                        }}
                        placeholder="新しいタグ..."
                        className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-700 w-24 focus:outline-none focus:border-blue-500"
                      />
                      {customTagInput.trim() && (
                        <button
                          type="button"
                          onClick={handleAddCustomTag}
                          className="px-2 py-1 bg-slate-800 text-white rounded-lg text-xs font-bold hover:bg-slate-900 transition-colors cursor-pointer"
                        >
                          追加
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Form Mode Switcher: 3-Slot vs Free Markdown (matching IMG_1146 & IMG_1147) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60">
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => handleSwitchInputType('structured')}
                      className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                        editorInputType === 'structured'
                          ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Target className="w-3.5 h-3.5" />
                      <span>🎯 3マス穴埋め (If-Then)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchInputType('free')}
                      className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                        editorInputType === 'free'
                          ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>📝 自由記述 (Markdown)</span>
                    </button>
                  </div>

                  <div className="text-xs text-slate-500">
                    {editorInputType === 'structured'
                      ? '※ Markdown記号不要・自動整形されます'
                      : '※ コピーしたMarkdownをそのまま貼り付けできます'}
                  </div>
                </div>

                {/* Body Content: Free Markdown Paste Mode vs 3-Slot Form */}
                {editorInputType === 'free' ? (
                  /* ─── Free Markdown Direct Paste Area ─── */
                  <div className="space-y-3">
                    <textarea
                      value={freeMarkdownText}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFreeMarkdownText(val);
                        const slots = extractIfThenFromText(val);
                        setFormTrigger(slots.trigger || val);
                        setFormAction(slots.action);
                        setFormTrap(slots.pitfall);
                        if (formError) setFormError('');
                      }}
                      rows={8}
                      placeholder={`【AIやメモからコピーしたMarkdownをそのまま貼り付けられます】\n\n### 🎯 トリガー（もし〜なら）\n「すべての実数」を見たら\n\n### 💎 初手・鉄則（まず〜せよ）\n判別式 $D < 0$ または 最小値 $\\geqq 0$ に言い換えろ\n\n### ⚠️ 悪手・落とし穴（任意）\n最高次の係数が負の場合を忘れるな`}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all leading-relaxed custom-scrollbar resize-y"
                    />

                    {/* Realtime Live KaTeX Preview beneath textarea (matching IMG_1147) */}
                    <div className="p-3.5 bg-blue-50/40 border border-blue-100 rounded-xl space-y-2">
                      <div className="text-[11px] font-extrabold text-blue-700 uppercase tracking-wider flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5" />
                        <span>👁️ リアルタイム数式プレビュー</span>
                      </div>
                      {freeMarkdownText.trim() ? (
                        <div className="prose prose-slate max-w-none text-slate-800 text-xs sm:text-sm leading-relaxed">
                          <RenderMarkdown text={freeMarkdownText} />
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic">
                          Markdownを貼り付けるとここにリアルタイムで数式（KaTeX）プレビューが表示されます
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  /* ─── 3-Slot Form (matching IMG_1146) ─── */
                  <div className="space-y-3.5">
                    {/* Slot 1: Trigger (オモテ面: もし〜なら) */}
                    <div className="space-y-1.5 bg-amber-50/40 border border-amber-200/80 rounded-xl p-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-md bg-amber-500 text-white flex items-center justify-center text-[10px] font-mono font-black">
                            1
                          </span>
                          <span>🎯 トリガー（もし〜なら）</span>
                          <span className="text-rose-500 text-[10px]">*必須</span>
                        </label>
                        <span className="text-[10px] text-amber-800 font-bold bg-amber-100/60 px-1.5 py-0.2 rounded">
                          問題文の見た目・条件
                        </span>
                      </div>
                      <textarea
                        value={formTrigger}
                        onChange={(e) => {
                          setFormTrigger(e.target.value);
                          if (formError) setFormError('');
                        }}
                        placeholder="例: 2変数が動く最大・最小を見たら / $xy$ の項がある整数方程式なら"
                        rows={2}
                        className="w-full bg-white border border-amber-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all font-sans leading-relaxed"
                      />
                      {/* Quick Chips for Trigger */}
                      <div className="flex items-center gap-1 flex-wrap pt-0.5">
                        <span className="text-[10px] text-amber-900 font-extrabold">定型句:</span>
                        {[
                          '「すべての実数」を見たら',
                          '「最大・最小」で迷ったら',
                          '「整数問題」で詰まったら',
                          '「否定命題」の証明なら',
                          '「動くものが2つ以上」あるとき',
                          '「対称式・交代式」を見たら',
                          '「等式が1つ」与えられたら',
                          '「確率漸化式」を作るとき',
                        ].map((chip, cIdx) => (
                          <button
                            key={cIdx}
                            type="button"
                            onClick={() => {
                              setFormTrigger((prev) => (prev ? `${prev} / ${chip}` : chip));
                            }}
                            className="text-[10px] font-bold text-amber-900 bg-white hover:bg-amber-100 px-2 py-0.5 rounded border border-amber-300 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95"
                          >
                            ＋ {chip}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Slot 2: Action (ウラ面: まず〜せよ) */}
                    <div className="space-y-1.5 bg-blue-50/50 border border-blue-200/80 rounded-xl p-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-blue-900 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-md bg-blue-600 text-white flex items-center justify-center text-[10px] font-mono font-black">
                            2
                          </span>
                          <span>💎 初手・鉄則（まず〜せよ）</span>
                          <span className="text-rose-500 text-[10px]">*必須</span>
                        </label>
                        <span className="text-[10px] text-blue-800 font-bold bg-blue-100/60 px-1.5 py-0.2 rounded">
                          真っ先に取るべき最善アクション
                        </span>
                      </div>
                      <textarea
                        value={formAction}
                        onChange={(e) => {
                          setFormAction(e.target.value);
                          if (formError) setFormError('');
                        }}
                        placeholder="例: 同時に動かすな！まず1文字固定（予選決勝法）。または $= k$ と置いて逆手流。"
                        rows={3}
                        className="w-full bg-white border border-blue-200 rounded-xl p-2.5 text-xs text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans leading-relaxed"
                      />
                      {/* Quick Chips for Action */}
                      <div className="flex items-center gap-1 flex-wrap pt-0.5">
                        <span className="text-[10px] text-blue-900 font-extrabold">鉄則定型句:</span>
                        {[
                          '1文字固定法（予選決勝）でスライスせよ',
                          '文字を1つ消去して1変数関数に帰着せよ',
                          '実験（n=1,2,3）して規則性を炙り出せ',
                          '背理法または対偶法で否定から攻めよ',
                          '主客転倒（存在条件・逆手流）でD≧0を使え',
                          'グラフ・領域を図示して視覚化せよ',
                        ].map((chip, cIdx) => (
                          <button
                            key={cIdx}
                            type="button"
                            onClick={() => {
                              setFormAction((prev) => (prev ? `${prev}。${chip}` : chip));
                            }}
                            className="text-[10px] font-bold text-blue-900 bg-white hover:bg-blue-100 px-2 py-0.5 rounded border border-blue-300 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95"
                          >
                            ＋ {chip}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Slot 3: Trap (悪手・落とし穴) (Optional) */}
                    <div className="space-y-1.5 bg-rose-50/40 border border-rose-200/80 rounded-xl p-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-md bg-rose-500 text-white flex items-center justify-center text-[10px] font-mono font-black">
                            3
                          </span>
                          <span>⚠️ 悪手・落とし穴（任意）</span>
                        </label>
                        <span className="text-[10px] text-rose-800 font-bold bg-rose-100/60 px-1.5 py-0.2 rounded">
                          やってはいけないミス・減点トラップ
                        </span>
                      </div>
                      <textarea
                        value={formTrap}
                        onChange={(e) => setFormTrap(e.target.value)}
                        placeholder="例: 2変数を同時に動かして混沌に陥る。等号成立条件の確認を怠る。"
                        rows={2}
                        className="w-full bg-white border border-rose-200 rounded-xl p-2.5 text-xs text-rose-950 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 transition-all font-sans leading-relaxed"
                      />
                      {/* Quick Chips for Trap */}
                      <div className="flex items-center gap-1 flex-wrap pt-0.5">
                        <span className="text-[10px] text-rose-900 font-extrabold">注意点:</span>
                        {[
                          '文字で割る前の0チェックを忘れるな',
                          '文字消去時に変域の引継ぎを忘れるな',
                          '2変数を同時に動かして計算爆発させるな',
                          '十分性の確認（逆の確認）を怠るな',
                          '等号成立条件の確認を見落とすな',
                        ].map((chip, cIdx) => (
                          <button
                            key={cIdx}
                            type="button"
                            onClick={() => {
                              setFormTrap((prev) => (prev ? `${prev} / ${chip}` : chip));
                            }}
                            className="text-[10px] font-bold text-rose-900 bg-white hover:bg-rose-100 px-2 py-0.5 rounded border border-rose-300 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95"
                          >
                            ＋ {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Live KaTeX Card Preview (in Split or Preview Mode) */}
              {(editorViewMode === 'split' || editorViewMode === 'preview') && (
                <div className={`${
                  editorViewMode === 'preview' ? 'w-full' : 'md:col-span-6'
                } space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200 flex flex-col justify-between`}>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200/80">
                      <span className="text-xs font-black text-slate-700 flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5 text-blue-600" />
                        <span>リアルタイム・カードプレビュー</span>
                      </span>
                      <div className="flex gap-1">
                        {formTags.map((t) => (
                          <span key={t} className="text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.2 rounded">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Preview Front: Trigger */}
                    <div className="bg-white p-4 rounded-xl border border-amber-200 shadow-2xs space-y-1.5">
                      <div className="flex items-center gap-1 text-[11px] font-black text-amber-700">
                        <Target className="w-3.5 h-3.5" />
                        <span>🎯 【オモテ面: サイン・条件】</span>
                      </div>
                      <div className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug">
                        {formTrigger ? <RenderMarkdown text={formTrigger} /> : <span className="text-slate-300 italic">（サイン・条件を入力するとここに表示されます）</span>}
                      </div>
                    </div>

                    {/* Preview Back: Action & Trap */}
                    <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-2xs space-y-3">
                      <div className="space-y-1 bg-blue-50/60 p-3 rounded-lg border border-blue-100">
                        <div className="flex items-center gap-1 text-[11px] font-black text-blue-900">
                          <Lightbulb className="w-3.5 h-3.5 text-blue-600" />
                          <span>💎 【ウラ面: 取るべき初手・鉄則】</span>
                        </div>
                        <div className="text-xs sm:text-sm font-bold text-blue-950 leading-relaxed">
                          {formAction ? <RenderMarkdown text={formAction} /> : <span className="text-blue-300 italic">（初手・鉄則を入力するとここに表示されます）</span>}
                        </div>
                      </div>

                      {formTrap && (
                        <div className="space-y-1 bg-rose-50/60 p-2.5 rounded-lg border border-rose-100">
                          <div className="flex items-center gap-1 text-[10.5px] font-black text-rose-800">
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            <span>⚠️ 【悪手・落とし穴】</span>
                          </div>
                          <div className="text-xs font-bold text-rose-900 leading-relaxed">
                            <RenderMarkdown text={formTrap} />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <p className="text-[10.5px] text-slate-500 text-center pt-2">
                    ※ $...$ で囲むとKaTeX数式がリアルタイムで美麗にレンダリングされます。
                  </p>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleSaveModalForm}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
              >
                {editingCard ? '変更を保存する' : 'カードを作成して登録'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
