/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  X, 
  Dices, 
  Sparkles, 
  Search, 
  Star, 
  Tag, 
  SlidersHorizontal, 
  Check, 
  AlertCircle, 
  RotateCcw, 
  Plus, 
  Edit2, 
  Trash2, 
  BookmarkPlus,
  Folder,
  Heart,
  Clock,
} from 'lucide-react';
import { MathProblem, ProblemFolder } from '../types';
import { 
  QuizFilterOptions, 
  filterQuizCandidates, 
  DEFAULT_QUICK_KEYWORDS, 
  loadQuickKeywords, 
  saveQuickKeywords,
  QUIZ_TIMER_PRESETS,
  loadQuizTimerDuration,
  saveQuizTimerDuration,
  formatTimeShort,
} from '../lib/quizUtils';
import { getFolderColorConfig } from '../lib/folderStorage';
import { MasteryFilter, getMasteryStatus } from '../lib/masteryUtils';

interface RandomQuizConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  problems: MathProblem[];
  tags: string[];
  folders?: ProblemFolder[];
  initialFilter?: QuizFilterOptions | null;
  onStartQuizWithFilter: (filter: QuizFilterOptions) => void;
  // Current active list filters (for "Use current list filters" shortcut)
  currentListFilter?: {
    tag?: string;
    tags?: string[];
    folderId?: string;
    folderIds?: string[];
    keyword?: string;
    onlyWeak?: boolean;
    onlyFavorites?: boolean;
    masteryFilter?: MasteryFilter;
  } | null;
}

export default function RandomQuizConfigModal({
  isOpen,
  onClose,
  problems,
  tags,
  folders = [],
  initialFilter,
  onStartQuizWithFilter,
  currentListFilter,
}: RandomQuizConfigModalProps) {
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'all' | 'any'>('all');
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>([]);
  const [keyword, setKeyword] = useState<string>('');
  const [onlyWeak, setOnlyWeak] = useState<boolean>(false);
  const [onlyFavorites, setOnlyFavorites] = useState<boolean>(false);
  const [masteryFilter, setMasteryFilter] = useState<MasteryFilter>('all');
  const [selectedTimerDuration, setSelectedTimerDuration] = useState<number>(() => loadQuizTimerDuration());

  // Quick keywords list state
  const [quickKeywords, setQuickKeywords] = useState<string[]>(() => loadQuickKeywords());
  const [isEditingKeywords, setIsEditingKeywords] = useState<boolean>(false);
  const [newKeywordInput, setNewKeywordInput] = useState<string>('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState<string>('');

  // Sync state when opened
  useEffect(() => {
    if (isOpen) {
      setQuickKeywords(loadQuickKeywords());
      setIsEditingKeywords(false);
      setNewKeywordInput('');
      setEditingIndex(null);

      if (initialFilter) {
        const initTags = initialFilter.tags && initialFilter.tags.length > 0
          ? initialFilter.tags.filter(t => t !== 'すべて')
          : (initialFilter.tag && initialFilter.tag !== 'すべて' ? [initialFilter.tag] : []);
        setSelectedTags(initTags);
        setTagMatchMode(initialFilter.tagMatchMode || 'all');

        const initFolders = initialFilter.folderIds && initialFilter.folderIds.length > 0
          ? initialFilter.folderIds.filter(f => f !== 'すべて')
          : (initialFilter.folderId && initialFilter.folderId !== 'すべて' ? [initialFilter.folderId] : []);
        setSelectedFolderIds(initFolders);

        setKeyword(initialFilter.keyword || '');
        setOnlyWeak(!!initialFilter.onlyWeak);
        setOnlyFavorites(!!initialFilter.onlyFavorites);
        setMasteryFilter(initialFilter.masteryFilter || (initialFilter.onlyWeak ? 'failed' : 'all'));
        setSelectedTimerDuration(initialFilter.timerDurationSeconds ?? loadQuizTimerDuration());
      } else if (currentListFilter) {
        const listTags = currentListFilter.tags && currentListFilter.tags.length > 0
          ? currentListFilter.tags.filter(t => t !== 'すべて')
          : (currentListFilter.tag && currentListFilter.tag !== 'すべて' ? [currentListFilter.tag] : []);
        setSelectedTags(listTags);

        const listFolders = currentListFilter.folderIds && currentListFilter.folderIds.length > 0
          ? currentListFilter.folderIds.filter(f => f !== 'すべて')
          : (currentListFilter.folderId && currentListFilter.folderId !== 'すべて' ? [currentListFilter.folderId] : []);
        setSelectedFolderIds(listFolders);

        setKeyword(currentListFilter.keyword || '');
        setOnlyWeak(!!currentListFilter.onlyWeak);
        setOnlyFavorites(!!currentListFilter.onlyFavorites);
        setMasteryFilter(currentListFilter.masteryFilter || (currentListFilter.onlyWeak ? 'failed' : 'all'));
        setSelectedTimerDuration(loadQuizTimerDuration());
      } else {
        setSelectedTags([]);
        setSelectedFolderIds([]);
        setKeyword('');
        setOnlyWeak(false);
        setOnlyFavorites(false);
        setMasteryFilter('all');
        setSelectedTimerDuration(loadQuizTimerDuration());
      }
    }
  }, [isOpen, initialFilter, currentListFilter]);

  const handleToggleTag = useCallback((tag: string) => {
    if (tag === 'すべて') {
      setSelectedTags([]);
      return;
    }
    setSelectedTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
  }, []);

  const handleToggleFolder = useCallback((folderId: string) => {
    if (folderId === 'すべて' || folderId === 'all') {
      setSelectedFolderIds([]);
      return;
    }
    setSelectedFolderIds(prev => prev.includes(folderId) ? prev.filter(f => f !== folderId) : [...prev, folderId]);
  }, []);

  // Keyword Management Handlers
  const handleAddKeyword = (kwToAdd?: string) => {
    const target = (kwToAdd !== undefined ? kwToAdd : newKeywordInput).trim();
    if (!target) return;
    if (quickKeywords.includes(target)) {
      setNewKeywordInput('');
      return;
    }
    const updated = [...quickKeywords, target];
    setQuickKeywords(updated);
    saveQuickKeywords(updated);
    setNewKeywordInput('');
  };

  const handleDeleteKeyword = (indexToDelete: number) => {
    const updated = quickKeywords.filter((_, idx) => idx !== indexToDelete);
    setQuickKeywords(updated);
    saveQuickKeywords(updated);
    if (editingIndex === indexToDelete) {
      setEditingIndex(null);
    }
  };

  const handleStartEditKeyword = (index: number, val: string) => {
    setEditingIndex(index);
    setEditingValue(val);
  };

  const handleSaveEditedKeyword = (index: number) => {
    const trimmed = editingValue.trim();
    if (!trimmed) {
      handleDeleteKeyword(index);
      return;
    }
    const updated = [...quickKeywords];
    updated[index] = trimmed;
    setQuickKeywords(updated);
    saveQuickKeywords(updated);
    setEditingIndex(null);
    setEditingValue('');
  };

  const handleResetKeywordsToDefault = async () => {
    if (await confirmDialog('定石キーワード一覧を初期状態に戻しますか？')) {
      const defaults = [...DEFAULT_QUICK_KEYWORDS];
      setQuickKeywords(defaults);
      saveQuickKeywords(defaults);
      setEditingIndex(null);
    }
  };

  // Calculate candidates dynamically
  const currentConfig: QuizFilterOptions = useMemo(() => ({
    tag: selectedTags.length === 1 ? selectedTags[0] : (selectedTags.length > 1 ? selectedTags[0] : 'すべて'),
    tags: selectedTags,
    tagMatchMode,
    folderId: selectedFolderIds.length === 1 ? selectedFolderIds[0] : (selectedFolderIds.length > 1 ? selectedFolderIds[0] : 'すべて'),
    folderIds: selectedFolderIds,
    keyword: keyword.trim(),
    onlyWeak: masteryFilter === 'failed' || onlyWeak,
    onlyFavorites,
    masteryFilter,
    timerDurationSeconds: selectedTimerDuration,
  }), [selectedTags, tagMatchMode, selectedFolderIds, keyword, onlyWeak, onlyFavorites, masteryFilter, selectedTimerDuration]);

  const matchingCandidates = useMemo(() => {
    return filterQuizCandidates(problems, currentConfig);
  }, [problems, currentConfig]);

  const allAvailableCount = useMemo(() => {
    return problems.filter(p => !!p.analysisResult || !!p.breakthroughPoint || !!p.problemText).length;
  }, [problems]);

  const favoriteCandidatesCount = useMemo(() => {
    return problems.filter(p => p.isFavorite && (!!p.analysisResult || !!p.breakthroughPoint || !!p.problemText)).length;
  }, [problems]);

  if (!isOpen) return null;

  const handleApplyCurrentList = () => {
    if (!currentListFilter) return;
    const listTags = currentListFilter.tags && currentListFilter.tags.length > 0
      ? currentListFilter.tags.filter(t => t !== 'すべて')
      : (currentListFilter.tag && currentListFilter.tag !== 'すべて' ? [currentListFilter.tag] : []);
    setSelectedTags(listTags);

    const listFolders = currentListFilter.folderIds && currentListFilter.folderIds.length > 0
      ? currentListFilter.folderIds.filter(f => f !== 'すべて')
      : (currentListFilter.folderId && currentListFilter.folderId !== 'すべて' ? [currentListFilter.folderId] : []);
    setSelectedFolderIds(listFolders);

    setKeyword(currentListFilter.keyword || '');
    setOnlyWeak(!!currentListFilter.onlyWeak);
    setOnlyFavorites(!!currentListFilter.onlyFavorites);
    setMasteryFilter(currentListFilter.masteryFilter || (currentListFilter.onlyWeak ? 'failed' : 'all'));
  };

  const handleResetFilters = () => {
    setSelectedTags([]);
    setSelectedFolderIds([]);
    setKeyword('');
    setOnlyWeak(false);
    setOnlyFavorites(false);
    setMasteryFilter('all');
  };

  const handleStart = () => {
    if (matchingCandidates.length === 0) return;
    onStartQuizWithFilter(currentConfig);
  };

  const handleQuickStartAll = () => {
    const allConfig: QuizFilterOptions = {
      tag: 'すべて',
      tags: [],
      folderId: 'すべて',
      folderIds: [],
      keyword: '',
      onlyWeak: false,
      onlyFavorites: false,
      timerDurationSeconds: selectedTimerDuration,
    };
    onStartQuizWithFilter(allConfig);
  };

  const hasCurrentListFilters = currentListFilter && (
    (currentListFilter.tags && currentListFilter.tags.length > 0) ||
    (currentListFilter.tag && currentListFilter.tag !== 'すべて') ||
    (currentListFilter.folderIds && currentListFilter.folderIds.length > 0) ||
    (currentListFilter.folderId && currentListFilter.folderId !== 'すべて') ||
    (currentListFilter.keyword && currentListFilter.keyword.trim().length > 0) ||
    currentListFilter.onlyWeak ||
    currentListFilter.onlyFavorites
  );

  return (
    <div 
      className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fadeIn"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-lg w-full my-auto flex flex-col max-h-[90vh] overflow-hidden text-slate-800 animate-fadeIn"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-shrink-0 bg-blue-600 text-white">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white shrink-0">
              <Dices className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h3 className="font-extrabold text-white text-sm sm:text-base tracking-tight flex items-center gap-1.5">
                <span>🎲 ランダム読み始めクイズ 出題設定</span>
              </h3>
              <p className="text-[11px] text-blue-100/90 font-sans">
                特定の分野やフォルダ、キーワードに絞って10秒で読み始めを思い出す練習
              </p>
            </div>
          </div>

          <button
            type="button"
            id="quiz-config-close-btn"
            onClick={onClose}
            className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
           aria-label="閉じる">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-slate-800 scrollbar-thin">
          
          {/* Quick List Sync Banner */}
          {hasCurrentListFilters && (
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="text-slate-700 truncate">
                  リストの絞り込み条件（
                  {currentListFilter.tags && currentListFilter.tags.length > 0 ? `${currentListFilter.tags.join(', ')} ` : currentListFilter.tag !== 'すべて' && `${currentListFilter.tag} `}
                  {currentListFilter.keyword && `「${currentListFilter.keyword}」 `}
                  {currentListFilter.onlyWeak && `弱点のみ`}
                  ）
                </span>
              </div>
              <button
                type="button"
                id="apply-current-list-filter-btn"
                onClick={handleApplyCurrentList}
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-extrabold rounded-lg text-[11px] shrink-0 transition-all active:scale-95 cursor-pointer shadow-2xs"
              >
                この条件をコピー
              </button>
            </div>
          )}

          {/* 1. Folder Selector (Multi-select OR matching) */}
          {folders && folders.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1">
                  <Folder className="w-3.5 h-3.5 text-blue-600" />
                  <span>1. フォルダを選択（複数選択可・任意）</span>
                </label>
                <span className="text-[11px] text-slate-500 font-bold">
                  選択中: <span className="text-blue-600 font-extrabold">{selectedFolderIds.length === 0 ? 'すべて' : `${selectedFolderIds.length}個`}</span>
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 bg-slate-50 rounded-2xl border border-slate-200/80 scrollbar-thin">
                <button
                  type="button"
                  onClick={() => handleToggleFolder('すべて')}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                    selectedFolderIds.length === 0
                      ? 'bg-blue-600 text-white shadow-xs font-extrabold'
                      : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200/60'
                  }`}
                >
                  すべて
                </button>
                {folders.map((folder) => {
                  const isSelected = selectedFolderIds.includes(folder.id);
                  const colorConfig = getFolderColorConfig(folder.color);
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => handleToggleFolder(folder.id)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 flex items-center gap-1 border ${
                        isSelected
                          ? `${colorConfig.badgeBg} ${colorConfig.badgeText} ${colorConfig.badgeBorder} ring-1 ring-blue-400 font-extrabold shadow-xs`
                          : 'bg-white text-slate-700 hover:bg-slate-200/80 border-slate-200/60'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${colorConfig.dotColor} shrink-0`} />
                      <span>{folder.name}</span>
                      {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Genre / Field Selector (Multi-select with AND/OR matching) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-blue-600" />
                  <span>2. 分野（ジャンル）を選択</span>
                </label>
                {/* AND / OR toggle */}
                <div className="inline-flex rounded-lg p-0.5 bg-slate-200 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setTagMatchMode('all')}
                    className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                      tagMatchMode === 'all'
                        ? 'bg-blue-600 text-white font-black shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="AND: 選択したすべてのタグを含む問題から出題"
                  >
                    AND (すべて一致)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTagMatchMode('any')}
                    className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                      tagMatchMode === 'any'
                        ? 'bg-blue-600 text-white font-black shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="OR: 選択したいずれかのタグを含む問題から出題"
                  >
                    OR (いずれか)
                  </button>
                </div>
              </div>
              <span className="text-[11px] text-slate-500 font-bold">
                選択中: <span className="text-blue-600 font-extrabold">{selectedTags.length === 0 ? 'すべて' : selectedTags.join(tagMatchMode === 'all' ? ' & ' : ' / ')}</span>
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1 bg-slate-50 rounded-2xl border border-slate-200/80 scrollbar-thin">
              <button
                type="button"
                onClick={() => handleToggleTag('すべて')}
                className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                  selectedTags.length === 0
                    ? 'bg-blue-600 text-white shadow-xs font-extrabold'
                    : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200/60'
                }`}
              >
                すべて
              </button>
              {tags.map((tag) => {
                const isSelected = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleTag(tag)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 flex items-center gap-1 ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs font-extrabold ring-1 ring-blue-400'
                        : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200/60'
                    }`}
                  >
                    <span>{tag}</span>
                    {isSelected && <Check className="w-3 h-3 text-white stroke-[2.5]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Keyword input & Suggestions */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1">
                <Search className="w-3.5 h-3.5 text-indigo-600" />
                <span>3. キーワード指定（任意）</span>
              </label>
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="text-[11px] text-slate-500 hover:text-slate-600 font-bold cursor-pointer"
                >
                  クリア
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
              <input
                type="text"
                id="quiz-config-keyword-input"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleStart();
                  }
                }}
                placeholder="例: 物質量、対照実験、保存量、北大、図表..."
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50/70 font-sans"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700 rounded-full cursor-pointer"
                 aria-label="検索語をクリア">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Quick Register current keyword if not present */}
            {keyword.trim() && !quickKeywords.includes(keyword.trim()) && (
              <div className="flex items-center justify-between bg-indigo-50/60 border border-indigo-100 rounded-xl px-2.5 py-1 text-[11px] text-indigo-900">
                <span className="truncate">「{keyword.trim()}」をよく使う定石リストに追加</span>
                <button
                  type="button"
                  onClick={() => handleAddKeyword(keyword.trim())}
                  className="flex items-center gap-0.5 text-indigo-700 hover:text-indigo-900 font-bold bg-white px-2 py-0.5 rounded-md border border-indigo-200 shadow-2xs cursor-pointer ml-1 shrink-0 active:scale-95"
                >
                  <BookmarkPlus className="w-3 h-3 text-indigo-600" />
                  <span>定石に保存</span>
                </button>
              </div>
            )}

            {/* Quick Keyword Suggestions Header & Management Toolbar */}
            <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-slate-700 font-extrabold flex items-center gap-1">
                    <span>💡 よく使う定石キーワード</span>
                    <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded-full font-bold">
                      {quickKeywords.length}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    id="toggle-edit-keywords-btn"
                    onClick={() => {
                      setIsEditingKeywords(!isEditingKeywords);
                      setEditingIndex(null);
                    }}
                    className={`text-[10.5px] px-2 py-0.5 rounded-lg font-bold border flex items-center gap-1 transition-all cursor-pointer ${
                      isEditingKeywords
                        ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                    title="定石キーワードの追加・削除・編集"
                  >
                    <Edit2 className="w-2.5 h-2.5" />
                    <span>{isEditingKeywords ? '編集完了' : '編集・追加'}</span>
                  </button>
                </div>
              </div>

              {/* Editing Panel (When isEditingKeywords is active) */}
              {isEditingKeywords && (
                <div className="p-2 bg-white rounded-xl border border-amber-200 shadow-2xs space-y-2 animate-fadeIn">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newKeywordInput}
                      onChange={(e) => setNewKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddKeyword();
                        }
                      }}
                      placeholder="新しい定石・キーワードを入力 (例: 限界試薬)"
                      className="flex-1 text-xs px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddKeyword()}
                      disabled={!newKeywordInput.trim()}
                      className={`px-2.5 py-1.5 text-xs font-bold rounded-lg flex items-center gap-0.5 cursor-pointer shadow-2xs ${
                        newKeywordInput.trim()
                          ? 'bg-blue-600 hover:bg-blue-700 text-white active:scale-95'
                          : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>追加</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                    <span>💡 各キーワードの「✕」で削除、タップして名前編集</span>
                    <button
                      type="button"
                      onClick={handleResetKeywordsToDefault}
                      className="text-slate-500 hover:text-amber-700 flex items-center gap-0.5 font-bold cursor-pointer underline"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>初期値に戻す</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Keyword Pills List */}
              <div className="flex flex-wrap items-center gap-1.5 max-h-36 overflow-y-auto pr-0.5 scrollbar-thin">
                {quickKeywords.length === 0 ? (
                  <div className="w-full py-2 text-center text-[11px] text-slate-500">
                    登録された定石キーワードがありません。「編集・追加」から追加してください。
                  </div>
                ) : (
                  quickKeywords.map((sug, index) => {
                    const isSelected = keyword === sug;

                    // If currently editing this item text inline
                    if (editingIndex === index) {
                      return (
                        <div key={index} className="flex items-center gap-1 bg-white border border-blue-400 rounded-lg p-0.5 shadow-xs">
                          <input
                            type="text"
                            autoFocus
                            value={editingValue}
                            onChange={(e) => setEditingValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSaveEditedKeyword(index);
                              } else if (e.key === 'Escape') {
                                setEditingIndex(null);
                              }
                            }}
                            className="text-xs px-1.5 py-0.5 w-20 bg-slate-50 rounded border-none outline-none font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedKeyword(index)}
                            className="p-1 text-blue-600 hover:bg-blue-50 rounded cursor-pointer"
                            title="保存" aria-label="保存"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingIndex(null)}
                            className="p-1 text-slate-500 hover:bg-slate-100 rounded cursor-pointer"
                            title="キャンセル" aria-label="キャンセル"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    }

                    // Normal & Edit View
                    return (
                      <div
                        key={`${sug}-${index}`}
                        className={`inline-flex items-center rounded-lg border text-[11px] font-bold transition-all ${
                          isSelected && !isEditingKeywords
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : isEditingKeywords
                            ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                            : 'bg-white text-slate-700 border-slate-200/90 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingKeywords) {
                              handleStartEditKeyword(index, sug);
                            } else {
                              // Toggle or set keyword
                              if (keyword === sug) {
                                setKeyword('');
                              } else {
                                setKeyword(sug);
                              }
                            }
                          }}
                          className="px-2 py-0.8 cursor-pointer text-left"
                          title={isEditingKeywords ? 'タップしてキーワード名を編集' : `「${sug}」をキーワードに設定`}
                        >
                          {sug}
                        </button>

                        {/* Edit Mode Buttons */}
                        {isEditingKeywords && (
                          <div className="flex items-center pr-1 space-x-0.5 border-l border-amber-200/60 pl-1 my-0.5">
                            <button
                              type="button"
                              onClick={() => handleStartEditKeyword(index, sug)}
                              className="p-0.5 text-amber-700 hover:text-amber-900 rounded cursor-pointer"
                              title="名前を編集" aria-label="名前を編集"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteKeyword(index)}
                              className="p-0.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              title="この定石を削除" aria-label="この定石を削除"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 4. Mastery Status Filter Selector (すべて / まだ挑んでない / 出来なかった / できるようになった) */}
          <div className="pt-2.5 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className={`p-1.5 rounded-xl ${
                  masteryFilter === 'mastered' ? 'bg-emerald-100 text-emerald-600' :
                  masteryFilter === 'failed' ? 'bg-rose-100 text-rose-600' :
                  masteryFilter === 'unattempted' ? 'bg-slate-200 text-slate-700' :
                  'bg-blue-100 text-blue-600'
                }`}>
                  <Star className="w-4 h-4 fill-current" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-slate-800 block">
                    4. 🎯 習得状況による出題絞り込み
                  </span>
                  <span className="text-[10.5px] text-slate-500 block">
                    「まだ挑んでない問題」や「出来なかった問題」に絞って集中演習
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <button
                type="button"
                id="quiz-config-mastery-all"
                onClick={() => {
                  setMasteryFilter('all');
                  setOnlyWeak(false);
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  masteryFilter === 'all'
                    ? 'bg-blue-600 text-white border-blue-600 font-extrabold shadow-2xs'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <span>全問から出題</span>
                <span className="text-[10px] font-mono opacity-80">（全ステータス）</span>
              </button>

              <button
                type="button"
                id="quiz-config-mastery-unattempted"
                onClick={() => {
                  setMasteryFilter('unattempted');
                  setOnlyWeak(false);
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  masteryFilter === 'unattempted'
                    ? 'bg-slate-700 text-white border-slate-700 font-extrabold shadow-2xs ring-2 ring-slate-300'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>まだ挑んでない</span>
                </span>
                <span className="text-[10px] font-mono opacity-80">初見演習に</span>
              </button>

              <button
                type="button"
                id="quiz-config-mastery-failed"
                onClick={() => {
                  setMasteryFilter('failed');
                  setOnlyWeak(true);
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  masteryFilter === 'failed'
                    ? 'bg-rose-600 text-white border-rose-600 font-extrabold shadow-2xs ring-2 ring-rose-300'
                    : 'bg-white hover:bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                  <span>出来なかった</span>
                </span>
                <span className="text-[10px] font-mono opacity-80">要復習の特訓</span>
              </button>

              <button
                type="button"
                id="quiz-config-mastery-mastered"
                onClick={() => {
                  setMasteryFilter('mastered');
                  setOnlyWeak(false);
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                  masteryFilter === 'mastered'
                    ? 'bg-emerald-600 text-white border-emerald-600 font-extrabold shadow-2xs ring-2 ring-emerald-300'
                    : 'bg-white hover:bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>できるようになった</span>
                </span>
                <span className="text-[10px] font-mono opacity-80">総仕上げに</span>
              </button>
            </div>
          </div>

          {/* 5. Favorite Filter Toggle */}
          <div className="pt-2.5 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className={`p-1.5 rounded-xl transition-colors ${
                  onlyFavorites ? 'bg-rose-100 text-rose-600' : 'bg-slate-100 text-slate-500'
                }`}>
                  <Heart className={`w-4 h-4 transition-transform active:scale-90 ${onlyFavorites ? 'fill-rose-500 text-rose-500' : 'text-slate-500'}`} />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <span>5. ❤️ お気に入り限定出題</span>
                    {favoriteCandidatesCount > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
                        {favoriteCandidatesCount}問登録中
                      </span>
                    )}
                  </span>
                  <span className="text-[10.5px] text-slate-500 block">
                    自分でブックマークした重要問題・良問のみを抽出して出題
                  </span>
                </div>
              </div>

              <button
                type="button"
                id="quiz-config-toggle-favorite"
                onClick={() => setOnlyFavorites(prev => !prev)}
                className={`py-1.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                  onlyFavorites
                    ? 'bg-rose-500 text-white border-rose-500 font-extrabold shadow-2xs ring-2 ring-rose-200'
                    : 'bg-white hover:bg-rose-50/50 hover:text-rose-600 text-slate-700 border-slate-200'
                }`}
                title={onlyFavorites ? '全問対象に戻す' : 'お気に入り問題のみに限定する'}
              >
                <Heart className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-white text-white' : 'text-rose-500'}`} />
                <span>{onlyFavorites ? 'お気に入りのみ ON' : '全問対象'}</span>
              </button>
            </div>
          </div>

          {/* 6. Timer Duration Preset Selector */}
          <div className="pt-2.5 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className="p-1.5 rounded-xl bg-indigo-100 text-indigo-600">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <span>6. ⏱️ 制限時間（タイマー）の設定</span>
                    <span className="text-[10px] bg-blue-100 text-blue-800 font-extrabold px-1.5 py-0.2 rounded-full border border-blue-200">
                      {formatTimeShort(selectedTimerDuration)}
                    </span>
                  </span>
                  <span className="text-[10.5px] text-slate-500 block">
                    「10秒」で読み始めを思い出す練習や「3分」じっくり手順・概略計算の練習など目的に応じて選択
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {QUIZ_TIMER_PRESETS.map((preset) => {
                const isSelected = selectedTimerDuration === preset.seconds;
                const isThreeMinutes = preset.seconds === 180;
                return (
                  <button
                    key={preset.seconds}
                    type="button"
                    onClick={() => {
                      setSelectedTimerDuration(preset.seconds);
                      saveQuizTimerDuration(preset.seconds);
                    }}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 font-extrabold shadow-2xs ring-2 ring-blue-300'
                        : isThreeMinutes
                        ? 'bg-indigo-50/70 hover:bg-indigo-100 text-indigo-900 border-indigo-200 font-bold'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      <span className="font-extrabold">{preset.label}</span>
                      <span className={`text-[9px] px-1 py-0.2 rounded ${
                        isSelected 
                          ? 'bg-white/25 text-white' 
                          : isThreeMinutes
                          ? 'bg-indigo-200 text-indigo-800 font-bold'
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                        {preset.badge}
                      </span>
                    </div>
                    <span className="text-[9.5px] opacity-80 truncate max-w-full font-normal">
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Candidates Match Summary Box */}
          <div className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between ${
            matchingCandidates.length > 0
              ? 'bg-blue-50/70 border-blue-200 text-blue-950'
              : 'bg-red-50/70 border-red-200 text-red-900'
          }`}>
            <div className="flex items-center space-x-2">
              {matchingCandidates.length > 0 ? (
                <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <div>
                <span className="text-xs font-extrabold block">
                  {matchingCandidates.length > 0 
                    ? `🎯 対象問題: ${matchingCandidates.length}問`
                    : '該当する問題がありません'}
                </span>
                <span className="text-[10.5px] text-slate-500 block">
                  {matchingCandidates.length > 0
                    ? `（全${allAvailableCount}問中からこの条件に合致する問題を選出）`
                    : '条件を緩和するか、別のキーワード・分野をお試しください'}
                </span>
              </div>
            </div>

            {(selectedTags.length > 0 || selectedFolderIds.length > 0 || keyword || onlyWeak || onlyFavorites) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[11px] text-slate-500 hover:text-slate-800 font-bold flex items-center gap-0.5 cursor-pointer bg-white px-2 py-1 rounded-lg border border-slate-200 shadow-2xs"
                title="条件を全問題にリセット"
              >
                <RotateCcw className="w-3 h-3" />
                <span>全問に戻す</span>
              </button>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={handleQuickStartAll}
            className="w-full sm:w-auto text-xs font-bold text-slate-600 hover:text-blue-700 hover:bg-slate-200/70 px-3 py-2 rounded-xl transition-all cursor-pointer text-center"
          >
            🎲 条件なしで全問から出題 ({allAvailableCount}問)
          </button>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-100 rounded-xl border border-slate-200 transition-all cursor-pointer shadow-2xs"
            >
              キャンセル
            </button>

            <button
              type="button"
              id="quiz-config-start-btn"
              disabled={matchingCandidates.length === 0}
              onClick={handleStart}
              className={`flex-1 sm:flex-initial px-5 py-2.5 font-extrabold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 ${
                matchingCandidates.length > 0
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-200'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed shadow-none'
              }`}
            >
              <Dices className="w-4 h-4 text-amber-300" />
              <span>🚀 この条件でクイズ開始 ({matchingCandidates.length}問)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
