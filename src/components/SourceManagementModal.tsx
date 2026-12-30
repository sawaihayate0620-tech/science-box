import React, { useState, useMemo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  School, 
  X, 
  Plus, 
  Trash2, 
  Edit3, 
  Search, 
  Check, 
  ExternalLink, 
  RotateCcw,
  Sparkles,
  Layers
} from 'lucide-react';
import { MathProblem } from '../types';
import { 
  DEFAULT_POPULAR_SOURCES, 
  extractBaseUniversityName,
  getStoredSources,
  saveStoredSources
} from '../lib/sourceStorage';
import { SearchInputBar } from './SearchInputBar';

interface SourceManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  problems: MathProblem[];
  sources: string[];
  onUpdateSources: (newSources: string[]) => void;
  onBatchRenameSource?: (oldSource: string, newSource: string) => void;
  onFilterBySource?: (source: string) => void;
}

export const SourceManagementModal: React.FC<SourceManagementModalProps> = ({
  isOpen,
  onClose,
  problems,
  sources,
  onUpdateSources,
  onBatchRenameSource,
  onFilterBySource,
}) => {
  const [newSourceInput, setNewSourceInput] = useState('');
  const [editingSource, setEditingSource] = useState<string | null>(null);
  const [editingNewName, setEditingNewName] = useState('');
  const [appliedSearchTerm, setAppliedSearchTerm] = useState('');

  const handleExecuteSearch = (val: string) => {
    setAppliedSearchTerm(val.trim());
  };

  const handleClearSearch = () => {
    setAppliedSearchTerm('');
  };

  // Count problems for each exact source & base university
  const { exactProblemSources, sourceStats } = useMemo(() => {
    const stats = new Map<string, number>();
    const problemSourcesSet = new Set<string>();

    // 1. Gather all actual registered sources in problems
    for (const p of problems) {
      const u = (p.university || '').trim();
      if (!u || u === '出典未設定' || u === '出典不明' || u === '出典未登録') continue;
      problemSourcesSet.add(u);
      stats.set(u, (stats.get(u) || 0) + 1);

      const base = extractBaseUniversityName(u);
      if (base && base !== u) {
        stats.set(base, (stats.get(base) || 0) + 1);
      }
    }

    // 2. Also ensure all custom/favorite sources are in stats
    for (const s of sources) {
      if (!stats.has(s)) {
        stats.set(s, 0);
      }
    }

    return {
      exactProblemSources: Array.from(problemSourcesSet),
      sourceStats: stats,
    };
  }, [sources, problems]);

  // Combined list of sources for display: PRIORITIZE sources with existing problems!
  const displaySourcesList = useMemo(() => {
    const all = Array.from(sourceStats.keys());
    let filtered = all;
    if (appliedSearchTerm.trim()) {
      const term = appliedSearchTerm.trim().toLowerCase();
      filtered = all.filter(s => s.toLowerCase().includes(term));
    }

    // Sort: Sources that have problems come first (descending by problem count)
    return filtered.sort((a, b) => {
      const countA = sourceStats.get(a) || 0;
      const countB = sourceStats.get(b) || 0;
      if (countA !== countB) {
        return countB - countA;
      }
      return a.localeCompare(b);
    });
  }, [sourceStats, appliedSearchTerm]);

  if (!isOpen) return null;

  // Sync all existing problem sources directly into sources master
  const handleSyncFromRegisteredProblems = () => {
    const newSourcesSet = new Set<string>(sources);
    for (const s of exactProblemSources) {
      newSourcesSet.add(s);
      const base = extractBaseUniversityName(s);
      if (base) newSourcesSet.add(base);
    }
    const updated = Array.from(newSourcesSet);
    onUpdateSources(updated);
    saveStoredSources(updated);
  };

  // Add a new source
  const handleAddSource = () => {
    const trimmed = newSourceInput.trim();
    if (!trimmed) return;
    if (!sources.includes(trimmed)) {
      const updated = [...sources, trimmed];
      onUpdateSources(updated);
      saveStoredSources(updated);
    }
    setNewSourceInput('');
  };

  // Delete a source from favorites
  const handleDeleteSource = (sourceToDelete: string) => {
    const updated = sources.filter(s => s !== sourceToDelete);
    onUpdateSources(updated);
    saveStoredSources(updated);
  };

  // Start editing a source
  const handleStartEdit = (source: string) => {
    setEditingSource(source);
    setEditingNewName(source);
  };

  // Save renamed source
  const handleSaveEdit = (oldSource: string) => {
    const trimmed = editingNewName.trim();
    if (!trimmed || trimmed === oldSource) {
      setEditingSource(null);
      return;
    }

    // Update in sources list
    const updated = sources.map(s => s === oldSource ? trimmed : s);
    if (!updated.includes(trimmed)) {
      updated.push(trimmed);
    }
    onUpdateSources(updated);
    saveStoredSources(updated);

    // Batch rename across problems if handler provided
    if (onBatchRenameSource) {
      onBatchRenameSource(oldSource, trimmed);
    }

    setEditingSource(null);
  };

  // Reset to default popular universities
  const handleResetToDefaults = async () => {
    if (await confirmDialog('登録出典リストを初期状態（主要大学・模試）に戻しますか？')) {
      onUpdateSources([...DEFAULT_POPULAR_SOURCES]);
      saveStoredSources(DEFAULT_POPULAR_SOURCES);
    }
  };

  // Jump to filter
  const handleJumpToSource = (source: string) => {
    if (onFilterBySource) {
      onFilterBySource(source);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-md w-full max-h-[85vh] flex flex-col p-5 animate-scaleUp text-slate-800">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-2.5 flex-shrink-0">
          <div className="flex items-center space-x-2">
            <div className="p-2 bg-blue-50 text-blue-700 rounded-xl">
              <School className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800 text-sm">🏛️ 出典・大学名マスター管理</h3>
              <p className="text-[10px] text-slate-500">登録済み問題の出典をワンタップ活用 & 一括置換</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
           aria-label="閉じる">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sync from registered problems quick action */}
        {exactProblemSources.length > 0 && (
          <div className="mb-2.5 p-2.5 bg-blue-50/80 rounded-2xl border border-blue-100 flex items-center justify-between gap-2 flex-shrink-0">
            <div className="flex items-center space-x-1.5 min-w-0">
              <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
              <div className="truncate">
                <p className="text-xs font-bold text-blue-900 truncate">
                  現在登録されている出典: <span className="font-extrabold text-blue-600">{exactProblemSources.length}件</span>
                </p>
                <p className="text-[10px] text-blue-700/80 font-medium">Webアプリ内の登録済み問題をそのままマスターへ反映できます</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSyncFromRegisteredProblems}
              className="px-2.5 py-1 min-h-[44px] bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-[10.5px] font-extrabold rounded-xl transition-all shadow-2xs shrink-0 cursor-pointer"
              title="登録済み問題の出典をすべてマスターに同期"
            >
              一括同期
            </button>
          </div>
        )}

        {/* Search & Add New Source */}
        <div className="space-y-2 mb-3 flex-shrink-0">
          <div className="flex items-center space-x-1.5">
            <input
              type="text"
              value={newSourceInput}
              onChange={(e) => setNewSourceInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddSource();
                }
              }}
              placeholder="新しい大学名や模試名を入力..."
              className="flex-1 min-h-[44px] text-xs p-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 font-sans"
            />
            <button
              type="button"
              onClick={handleAddSource}
              disabled={!newSourceInput.trim()}
              className="px-3 py-2 min-h-[44px] bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 text-white text-xs font-bold rounded-xl flex items-center gap-1 transition-all cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>追加</span>
            </button>
          </div>

          {/* Search filter for list with Search Button (Fully Isolated from Parent Re-renders) */}
          <SearchInputBar
            value={appliedSearchTerm}
            placeholder="登録済みの出典を絞り込み検索 (Enterで確定)..."
            size="sm"
            onSearch={handleExecuteSearch}
            onClear={handleClearSearch}
          />
        </div>

        {/* Scrollable Sources List */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5 scrollbar-thin bg-slate-50/70 rounded-2xl p-2 min-h-[160px]">
          {displaySourcesList.length === 0 ? (
            <div className="text-center py-8 text-slate-500">
              <School className="w-8 h-8 mx-auto stroke-1 mb-1 text-slate-300" />
              <p className="text-xs font-bold">出典が見つかりません</p>
              <p className="text-[10.5px] mt-0.5">上の入力欄から新しい出典を追加してください</p>
            </div>
          ) : (
            displaySourcesList.map((source) => {
              const count = sourceStats.get(source) || 0;
              const isEditing = editingSource === source;

              if (isEditing) {
                return (
                  <div key={source} className="flex items-center space-x-1.5 bg-white p-2 rounded-xl border border-blue-300 shadow-xs">
                    <input
                      type="text"
                      value={editingNewName}
                      onChange={(e) => setEditingNewName(e.target.value)}
                      className="flex-1 min-h-[44px] text-xs p-2 rounded-lg border border-slate-300 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(source)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                      title="保存" aria-label="保存"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSource(null)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-600 rounded-lg cursor-pointer"
                      title="キャンセル" aria-label="キャンセル"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={source}
                  className="flex items-center justify-between bg-white px-3 py-2 text-xs text-slate-800 font-bold rounded-xl border border-slate-200/80 hover:border-blue-200 transition-all shadow-2xs group"
                >
                  <div className="flex items-center space-x-2 min-w-0">
                    <span className="truncate">{source}</span>
                    {count > 0 ? (
                      <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.2 rounded font-extrabold shrink-0">
                        {count}問
                      </span>
                    ) : (
                      <span className="text-[9.5px] text-slate-300 font-normal shrink-0">0問</span>
                    )}
                  </div>

                  <div className="flex items-center space-x-1 shrink-0">
                    {count > 0 && onFilterBySource && (
                      <button
                        type="button"
                        onClick={() => handleJumpToSource(source)}
                        className="px-2 py-1 min-h-[44px] text-[10px] font-bold text-blue-600 hover:bg-blue-50 rounded-lg transition-colors flex items-center gap-0.5 cursor-pointer"
                        title="この大学の問題を表示"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>見る</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleStartEdit(source)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                      title="名前を変更 / 一括置換" aria-label="名前を変更 / 一括置換"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSource(source)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      title="候補から削除" aria-label="候補から削除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer controls */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-100 mt-3 flex-shrink-0 text-xs">
          <button
            type="button"
            onClick={handleResetToDefaults}
            className="text-[11px] text-slate-500 hover:text-slate-600 flex items-center gap-1 min-h-[44px] px-2 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>初期リストに戻す</span>
          </button>
          
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};

export default SourceManagementModal;
