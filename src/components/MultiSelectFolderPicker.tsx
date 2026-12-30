/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, X, Folder, Plus } from 'lucide-react';
import { ProblemFolder } from '../types';
import { getFolderColorConfig } from '../lib/folderStorage';

interface MultiSelectFolderPickerProps {
  selectedFolderIds: string[];
  onChange: (updatedFolderIds: string[]) => void;
  availableFolders: ProblemFolder[];
  placeholder?: string;
}

export default function MultiSelectFolderPicker({
  selectedFolderIds,
  onChange,
  availableFolders,
  placeholder = 'フォルダを選択（複数可）',
}: MultiSelectFolderPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleToggleFolder = (folderId: string) => {
    if (selectedFolderIds.includes(folderId)) {
      onChange(selectedFolderIds.filter((id) => id !== folderId));
    } else {
      onChange([...selectedFolderIds, folderId]);
    }
  };

  const handleRemoveFolder = (folderId: string) => {
    onChange(selectedFolderIds.filter((id) => id !== folderId));
  };

  const folderMap = new Map<string, ProblemFolder>();
  for (const f of availableFolders) {
    folderMap.set(f.id, f);
  }

  return (
    <div ref={containerRef} className="relative w-full text-slate-800 font-sans">
      {/* Trigger Button & Selected Badges */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full min-h-[44px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer bg-white ${
          isOpen
            ? 'border-blue-500 ring-2 ring-blue-500/20'
            : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          {selectedFolderIds.length === 0 ? (
            <span className="text-xs sm:text-sm text-slate-500 flex items-center gap-1.5">
              <Folder className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>{placeholder}（未選択の場合は未分類）</span>
            </span>
          ) : (
            selectedFolderIds.map((fId) => {
              const f = folderMap.get(fId);
              const name = f ? f.name : 'フォルダ';
              const colorConfig = getFolderColorConfig(f?.color);
              return (
                <span
                  key={fId}
                  className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg text-xs font-bold border shadow-2xs ${colorConfig.badgeBg} ${colorConfig.badgeText} ${colorConfig.badgeBorder}`}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  <Folder className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[120px]">{name}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveFolder(fId);
                    }}
                    className="hover:opacity-75 min-w-[44px] min-h-[44px] flex items-center justify-center rounded cursor-pointer"
                    title="解除" aria-label="解除"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-blue-600' : ''
          }`}
        />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 animate-fadeIn max-h-60 overflow-y-auto space-y-1">
          <div className="px-2 py-1 text-[11px] font-bold text-slate-500 border-b border-slate-100 flex items-center justify-between">
            <span>フォルダを選択（タップで追加・解除）</span>
            <span className="text-blue-600 font-extrabold">{selectedFolderIds.length}件選択中</span>
          </div>

          {availableFolders.length === 0 ? (
            <div className="p-3 text-center text-xs text-slate-500">
              フォルダがまだ作成されていません
            </div>
          ) : (
            availableFolders.map((folder) => {
              const isChecked = selectedFolderIds.includes(folder.id);
              const colorConfig = getFolderColorConfig(folder.color);

              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => handleToggleFolder(folder.id)}
                  className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                    isChecked
                      ? 'bg-blue-50 text-blue-900 font-extrabold'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center space-x-2.5 min-w-0">
                    <div
                      className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 border ${
                        isChecked
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Folder className={`w-3.5 h-3.5 ${colorConfig.badgeText} shrink-0`} />
                        <span className="truncate">{folder.name}</span>
                      </div>
                      {folder.description && (
                        <p className="text-[10px] text-slate-500 truncate mt-0.5">
                          {folder.description}
                        </p>
                      )}
                    </div>
                  </div>
                  {isChecked && (
                    <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-bold shrink-0">
                      所属中
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
