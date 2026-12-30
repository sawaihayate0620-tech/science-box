import React, { useState, useMemo, useEffect } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import {
  Sparkles,
  Plus,
  Trash2,
  Edit2,
  Check,
  Search,
  Copy,
  Brain,
  Zap,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  X,
  FileText,
  Flame,
  CheckCircle2,
  Maximize2,
  Volume2,
  List,
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { SubconsciousMemo, useSubconsciousMemos } from '../hooks/useSubconsciousMemos';
import { RenderMarkdown } from '../lib/math';

interface SubconsciousMemoTabProps {
  hook?: ReturnType<typeof useSubconsciousMemos>;
}

export default function SubconsciousMemoTab({ hook }: SubconsciousMemoTabProps) {
  const localHook = useSubconsciousMemos();
  const {
    memos,
    addMemo,
    addBatchMemos,
    updateMemo,
    toggleMastered,
    deleteMemo,
    resetToInitial,
    reorderMemos,
  } = hook || localHook;

  // New Memo Form State
  const [inputText, setInputText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('化学・反応と計算');
  const [customCategory, setCustomCategory] = useState('');
  const [priority, setPriority] = useState<'high' | 'normal'>('high');

  // Filter & Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'mastered' | 'unmastered'>('all');

  // Inline Editing State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editPriority, setEditPriority] = useState<'high' | 'normal'>('normal');

  // Modal States
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchCategory, setBatchCategory] = useState('共通・心構え');

  const [isFlashModeOpen, setIsFlashModeOpen] = useState(false);
  const [flashIndex, setFlashIndex] = useState(0);
  const [flashPaper, setFlashPaper] = useState<'white' | 'ivory'>('white');

  // Keyboard navigation for Flash Card mode
  useEffect(() => {
    if (!isFlashModeOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        setFlashIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setFlashIndex((prev) => Math.min(memos.length - 1, prev + 1));
      } else if (e.key === 'Escape') {
        setIsFlashModeOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFlashModeOpen, memos.length]);

  const [copySuccess, setCopySuccess] = useState(false);

  // Categories list
  const existingCategories = useMemo(() => {
    const set = new Set<string>();
    memos.forEach((m) => {
      if (m.category) set.add(m.category);
    });
    // Add default options if not present
    ['化学・反応と計算', '生物・図と用語', '物理・法則と図', '地学・図表と用語', '共通・心構え'].forEach((c) => set.add(c));
    return Array.from(set);
  }, [memos]);

  // Handle Adding single bullet note
  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    const cat = customCategory.trim() ? customCategory.trim() : selectedCategory;
    addMemo(inputText, cat, priority);
    setInputText('');
    setCustomCategory('');
  };

  // Handle Batch Import
  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchText.trim()) return;
    addBatchMemos(batchText, batchCategory);
    setBatchText('');
    setIsBatchModalOpen(false);
  };

  // Filtered Memos
  const filteredMemos = useMemo(() => {
    return memos.filter((memo) => {
      // Category filter
      if (filterCategory !== 'all' && memo.category !== filterCategory) {
        return false;
      }
      // Status filter
      if (filterStatus === 'mastered' && !memo.isMastered) return false;
      if (filterStatus === 'unmastered' && memo.isMastered) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesText = memo.text.toLowerCase().includes(q);
        const matchesCat = memo.category.toLowerCase().includes(q);
        if (!matchesText && !matchesCat) return false;
      }

      return true;
    });
  }, [memos, filterCategory, filterStatus, searchQuery]);

  // Statistics
  const totalCount = memos.length;
  const masteredCount = memos.filter((m) => m.isMastered).length;
  const progressPercent = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

  // Copy as formatted bullet list
  const handleCopyAsList = () => {
    if (memos.length === 0) return;

    // Group by category
    const grouped: Record<string, string[]> = {};
    memos.forEach((m) => {
      const cat = m.category || '全般';
      if (!grouped[cat]) grouped[cat] = [];
      const prefix = m.text.startsWith('・') ? '' : '・';
      const statusStr = m.isMastered ? ' [刷り込み完了]' : '';
      grouped[cat].push(`${prefix}${m.text}${statusStr}`);
    });

    let output = '【試験本番・刷り込み箇条書きメモ】\n';
    Object.entries(grouped).forEach(([cat, lines]) => {
      output += `\n■ ${cat}\n${lines.join('\n')}\n`;
    });

    navigator.clipboard.writeText(output.trim()).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  // Move item up/down
  const handleMove = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= memos.length) return;

    const newArr = [...memos];
    const temp = newArr[index];
    newArr[index] = newArr[targetIdx];
    newArr[targetIdx] = temp;
    reorderMemos(newArr);
  };

  // Start Inline Edit
  const handleStartEdit = (memo: SubconsciousMemo) => {
    setEditingId(memo.id);
    setEditVal(memo.text);
    setEditCategory(memo.category);
    setEditPriority(memo.priority || 'normal');
  };

  // Save Inline Edit
  const handleSaveEdit = (id: string) => {
    if (!editVal.trim()) return;
    updateMemo(id, {
      text: editVal.trim(),
      category: editCategory.trim() || '全般',
      priority: editPriority,
    });
    setEditingId(null);
  };

  return (
    <div className="w-full p-3 sm:p-5 md:p-6 space-y-6 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl px-3.5 py-2.5 shadow-md border border-indigo-800/40 flex flex-wrap items-center gap-2.5 min-w-0">
        <span className="bg-white/90 rounded-xl p-1 shrink-0"><PixelIcon name="subconsciousMemo" size={24} /></span>
        <h1 className="text-base font-black tracking-tight text-white truncate">刷り込みメモ帳</h1>
        <span className="text-xs font-bold text-slate-300 shrink-0">
          定着 {masteredCount}件 / 全{totalCount}件（<span className="text-amber-300 font-extrabold">{progressPercent}%</span>）
        </span>
        <span className="hidden sm:block w-20 h-1.5 bg-slate-800/80 rounded-full overflow-hidden border border-white/10 shrink-0" aria-hidden="true">
          <span
            className="block bg-gradient-to-r from-amber-400 to-emerald-400 h-full rounded-full transition-all duration-500"
            style={{ width: `${progressPercent}%` }}
          />
        </span>
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (memos.length > 0) {
                    setFlashIndex(0);
                    setIsFlashModeOpen(true);
                  }
                }}
                disabled={memos.length === 0}
                className="px-2.5 py-1.5 bg-amber-700 hover:bg-amber-700 disabled:opacity-50 text-slate-950 font-black text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                title="全画面で高速にパラパラ見返す刷り込みモード"
              >
                <Zap className="w-4 h-4 text-slate-950 fill-current" />
                <span>高速刷り込み</span>
              </button>

              <button
                type="button"
                onClick={handleCopyAsList}
                disabled={memos.length === 0}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                title="箇条書きテキストとしてコピー"
              >
                {copySuccess ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span className="hidden sm:inline">{copySuccess ? 'コピー完了' : 'コピー'}</span>
              </button>
        </div>
      </div>

      {/* Quick Add Form Section */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-slate-200 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-600" />
            <span>新しい刷り込み箇条書きを追加</span>
          </h2>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsBatchModalOpen(true)}
              className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
              <span>一括登録</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                if (await confirmDialog('初期サンプル例（「積分区間はヒントのかたまり」など）を再読み込みしますか？')) {
                  resetToInitial();
                }
              }}
              className="text-xs font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
              title="初期サンプルに戻す"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">初期例を復元</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleAddSubmit} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            {/* Category Select */}
            <div className="sm:w-48 shrink-0">
              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  if (e.target.value !== 'NEW') {
                    setCustomCategory('');
                  }
                }}
                className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {existingCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="NEW">+ 新規カテゴリー作成...</option>
              </select>
            </div>

            {selectedCategory === 'NEW' && (
              <input
                type="text"
                placeholder="新しいカテゴリー名..."
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                className="sm:w-40 text-xs bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            )}

            {/* Priority Toggle */}
            <div className="flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs font-bold shrink-0">
              <button
                type="button"
                onClick={() => setPriority('high')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                  priority === 'high' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>最重要</span>
              </button>
              <button
                type="button"
                onClick={() => setPriority('normal')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                  priority === 'normal' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>通常</span>
              </button>
            </div>
          </div>

          {/* Main Input Field */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <span className="absolute left-3.5 top-2.5 text-slate-500 font-bold select-none text-sm">・</span>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="例: 積分区間はヒントのかたまり / 階差数列は $n \ge 2$ の時から （$ ... $ で数式可）"
                className="w-full text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-4 py-2.5 text-slate-900 font-medium placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={!inputText.trim()}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-extrabold rounded-xl shadow-md transition-all flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>追加</span>
            </button>
          </div>
        </form>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-slate-100/80 p-2.5 rounded-2xl border border-slate-200/80">
        {/* Category Pills Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none text-xs font-bold">
          <button
            type="button"
            onClick={() => setFilterCategory('all')}
            className={`px-3 py-1.5 rounded-xl whitespace-nowrap transition-all cursor-pointer ${
              filterCategory === 'all' ? 'bg-slate-900 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/80'
            }`}
          >
            すべて ({memos.length})
          </button>
          {existingCategories.map((cat) => {
            const count = memos.filter((m) => m.category === cat).length;
            if (count === 0 && filterCategory !== cat) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`px-3 py-1.5 rounded-xl whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                  filterCategory === cat ? 'bg-blue-600 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                <span>{cat}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${filterCategory === cat ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Status Filter */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex-1 md:w-48">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-500" />
            <input
              type="text"
              placeholder="検索..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full text-xs bg-white border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-2 text-slate-500 hover:text-slate-600"
               aria-label="検索語をクリア">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as any)}
            className="text-xs font-bold bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            <option value="all">全ステータス</option>
            <option value="unmastered">未定着のみ</option>
            <option value="mastered">刷り込み完了</option>
          </select>
        </div>
      </div>

      {/* Bullet Items List */}
      <div className="space-y-3">
        {filteredMemos.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 text-center space-y-3 border border-slate-200 shadow-2xs">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-700">該当する刷り込みメモが見つかりません</h3>
            <p className="text-xs text-slate-500">上の入力欄から自分に刷り込みたい思考の鉄則を追加してみましょう。</p>
          </div>
        ) : (
          filteredMemos.map((memo, idx) => {
            const originalIndex = memos.findIndex((m) => m.id === memo.id);
            const isEditing = editingId === memo.id;

            return (
              <div
                key={memo.id}
                className={`bg-white rounded-2xl p-4 border transition-all duration-200 shadow-2xs group ${
                  memo.isMastered
                    ? 'border-emerald-200 bg-emerald-50/20 opacity-80 hover:opacity-100'
                    : memo.priority === 'high'
                    ? 'border-amber-200/90 shadow-xs'
                    : 'border-slate-200 hover:border-blue-300'
                }`}
              >
                {isEditing ? (
                  /* Inline Editing Mode */
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value)}
                        placeholder="カテゴリー名"
                        className="sm:w-48 text-xs font-bold bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                      />
                      <div className="flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => setEditPriority('high')}
                          className={`px-3 py-1 rounded-lg ${
                            editPriority === 'high' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-600'
                          }`}
                        >
                          最重要
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditPriority('normal')}
                          className={`px-3 py-1 rounded-lg ${
                            editPriority === 'normal' ? 'bg-white text-slate-800' : 'text-slate-600'
                          }`}
                        >
                          通常
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={editVal}
                      onChange={(e) => setEditVal(e.target.value)}
                      className="w-full text-xs sm:text-sm bg-white border border-blue-400 rounded-xl p-2.5 text-slate-900 font-bold focus:outline-none"
                    />

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(memo.id)}
                        className="px-4 py-1.5 text-xs font-black bg-blue-600 text-white rounded-xl shadow-xs"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Standard Display Mode */
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      {/* Toggle Mastered Checkbox */}
                      <button
                        type="button"
                        onClick={() => toggleMastered(memo.id)}
                        className={`mt-0.5 w-5 h-5 rounded-lg border transition-all flex items-center justify-center shrink-0 cursor-pointer ${
                          memo.isMastered
                            ? 'bg-emerald-500 border-emerald-600 text-white shadow-xs'
                            : 'border-slate-300 hover:border-blue-500 bg-white text-transparent'
                        }`}
                        title={memo.isMastered ? '刷り込み完了（タップで解除）' : '身体にしみ込んだ（タップで完了）'} aria-label={memo.isMastered ? '刷り込み完了（タップで解除）' : '身体にしみ込んだ（タップで完了）'}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>

                      {/* Bullet Marker & Text */}
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                            {memo.category}
                          </span>

                          {memo.priority === 'high' && (
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                              <Flame className="w-3 h-3 text-amber-600 fill-amber-500" />
                              <span>最重要刷り込み</span>
                            </span>
                          )}

                          {memo.isMastered && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              <span>刷り込み完了</span>
                            </span>
                          )}
                        </div>

                        {/* Text Rendered with KaTeX */}
                        <div className={`text-sm sm:text-base font-extrabold text-slate-900 leading-relaxed flex items-start gap-1.5 ${
                          memo.isMastered ? 'line-through text-slate-500 font-normal' : ''
                        }`}>
                          <span className="text-blue-600 select-none text-base">・</span>
                          <div className="flex-1 overflow-x-auto">
                            <RenderMarkdown text={memo.text} />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Action Controls */}
                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity shrink-0">
                      {/* Move Up/Down */}
                      {originalIndex > 0 && (
                        <button
                          type="button"
                          onClick={() => handleMove(originalIndex, 'up')}
                          className="p-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="上に移動" aria-label="上に移動"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                      )}
                      {originalIndex < memos.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleMove(originalIndex, 'down')}
                          className="p-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="下に移動" aria-label="下に移動"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleStartEdit(memo)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                        title="編集" aria-label="編集"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (await confirmDialog({ message: 'この箇条書き項目を削除しますか？', confirmText: '削除する', danger: true })) {
                            deleteMemo(memo.id);
                          }
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="削除" aria-label="削除"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 🚀 High-Speed Flash Review Modal (Dark Focus Theatre Stage + Crisp Pure Paper Card for Maximum Readability) */}
      {isFlashModeOpen && memos.length > 0 && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fadeIn"
          onClick={() => setIsFlashModeOpen(false)}
        >
          <div 
            className="bg-[#0f172a] border border-slate-700/80 rounded-3xl max-w-3xl w-full p-5 sm:p-7 text-white shadow-2xl space-y-4 relative overflow-hidden ring-1 ring-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center font-black shadow-xs">
                  <Zap className="w-4 h-4 fill-amber-400 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                    <span>高速刷り込みモード</span>
                    <span className="text-[10px] font-extrabold text-blue-300 bg-blue-950/80 border border-blue-700 px-2 py-0.5 rounded-full">
                      高コントラスト単語帳
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500">試験直前の脳内自動化フラッシュカード（◀ ▶ キー / スペースで移動可）</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {/* Paper Tone Toggle */}
                <div className="flex rounded-lg bg-slate-800 p-0.5 border border-slate-700 text-[11px] font-bold shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setFlashPaper('white')}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      flashPaper === 'white' 
                        ? 'bg-blue-600 text-white font-black shadow-xs' 
                        : 'text-slate-500 hover:text-white'
                    }`}
                  >
                    白紙
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlashPaper('ivory')}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      flashPaper === 'ivory' 
                        ? 'bg-amber-200 text-amber-950 font-black shadow-xs' 
                        : 'text-slate-500 hover:text-white'
                    }`}
                  >
                    生成り紙
                  </button>
                </div>

                <span className="text-xs font-mono font-extrabold text-blue-300 bg-blue-950/80 px-3 py-1 rounded-full border border-blue-800 shadow-2xs">
                  {flashIndex + 1} / {memos.length}
                </span>

                <button
                  type="button"
                  onClick={() => setIsFlashModeOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-white rounded-full hover:bg-slate-800 cursor-pointer transition-colors"
                  title="閉じる (Esc)" aria-label="閉じる (Esc)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Deck Progress Bar */}
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden border border-slate-700/60">
              <div 
                className="bg-blue-500 h-full transition-all duration-300 shadow-sm"
                style={{ width: `${((flashIndex + 1) / memos.length) * 100}%` }}
              />
            </div>

            {/* 📄 High-Contrast Standout Flashcard (Clear Paper Separation against Dark Slate Backdrop) */}
            <div 
              className={`min-h-[240px] sm:min-h-[280px] flex flex-col justify-center items-center text-center p-6 sm:p-10 rounded-2xl border-2 transition-all space-y-5 relative overflow-hidden select-text ${
                flashPaper === 'white'
                  ? 'bg-white border-slate-200 shadow-[0_20px_50px_rgba(0,0,0,0.6)] ring-4 ring-blue-500/10 text-slate-950'
                  : 'bg-[#fffdf2] border-[#e6d8b5] shadow-[0_20px_50px_rgba(0,0,0,0.6)] ring-4 ring-amber-500/10 text-[#1a1409]'
              }`}
            >
              {/* Top Accent Ribbon */}
              <div className="absolute top-0 left-0 right-0 h-2 bg-blue-600" />

              {/* Category & Status Badges */}
              <div className="flex items-center gap-2 flex-wrap justify-center">
                <span className="text-xs font-black px-3 py-1 rounded-full bg-blue-100 text-blue-900 border border-blue-300 shadow-2xs">
                  {memos[flashIndex]?.category || '刷り込み鉄則'}
                </span>

                {memos[flashIndex]?.priority === 'high' && (
                  <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1 shadow-2xs">
                    <Flame className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
                    <span>最重要</span>
                  </span>
                )}

                {memos[flashIndex]?.isMastered && (
                  <span className="text-xs font-black text-emerald-900 flex items-center gap-1 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded-full shadow-2xs">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    <span>身体にしみ込んだ！</span>
                  </span>
                )}
              </div>

              {/* Large, Ultra-Readable Black Ink Bullet Point Text */}
              <div className="text-xl sm:text-2xl md:text-3xl font-black leading-relaxed max-w-2xl mx-auto flex items-start justify-center gap-2 text-left">
                <span className="text-blue-600 select-none text-2xl sm:text-3xl shrink-0 font-bold">・</span>
                <div className="flex-1 overflow-x-auto font-black text-slate-950">
                  <RenderMarkdown text={memos[flashIndex]?.text || ''} />
                </div>
              </div>
            </div>

            {/* Bottom Controls */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setFlashIndex((prev) => Math.max(0, prev - 1))}
                  disabled={flashIndex === 0}
                  className="flex-1 sm:flex-none px-4 py-2.5 bg-slate-800 hover:bg-slate-700 active:scale-95 disabled:opacity-40 disabled:pointer-events-none text-slate-200 border border-slate-700 font-extrabold text-xs rounded-xl cursor-pointer transition-all shadow-xs"
                >
                  ◀ 前へ (←)
                </button>
                <button
                  type="button"
                  onClick={() => setFlashIndex((prev) => Math.min(memos.length - 1, prev + 1))}
                  disabled={flashIndex === memos.length - 1}
                  className="flex-1 sm:flex-none px-5 py-2.5 bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-40 disabled:pointer-events-none text-white font-black text-xs rounded-xl cursor-pointer transition-all shadow-lg shadow-blue-600/30"
                >
                  次へ (→ / Space) ▶
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  toggleMastered(memos[flashIndex].id);
                }}
                className={`w-full sm:w-auto px-5 py-2.5 font-black text-xs rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95 shadow-md ${
                  memos[flashIndex]?.isMastered
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30'
                }`}
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>{memos[flashIndex]?.isMastered ? '定着を解除する' : '身体にしみ込んだ！（定着済みにする）'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📝 Batch Text Input Modal */}
      {isBatchModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 text-slate-800 shadow-2xl space-y-4 border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <List className="w-5 h-5 text-indigo-600" />
                <span>箇条書きテキストの一括登録</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 rounded-full hover:bg-slate-100"
               aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBatchSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">一括設定カテゴリー</label>
                <input
                  type="text"
                  value={batchCategory}
                  onChange={(e) => setBatchCategory(e.target.value)}
                  placeholder="例: 化学・反応と計算"
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  箇条書きテキスト (改行区切りで複数項目を一気に読み込みます)
                </label>
                <textarea
                  rows={6}
                  value={batchText}
                  onChange={(e) => setBatchText(e.target.value)}
                  placeholder={`・積分区間はヒントのかたまり\n・積分区間はできるだけシンプルに\n・階差数列は n≧2の時から\n・対称性はまず x=0 や x=a で疑う`}
                  className="w-full text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsBatchModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={!batchText.trim()}
                  className="px-5 py-2 text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl shadow-md"
                >
                  一括追加する
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
