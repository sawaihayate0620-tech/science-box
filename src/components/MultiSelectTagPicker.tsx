import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, X, AlertCircle } from 'lucide-react';

interface MultiSelectTagPickerProps {
  selectedTags: string[];
  onChange: (updatedTags: string[]) => void;
  availableTags: string[];
}

export default function MultiSelectTagPicker({
  selectedTags,
  onChange,
  availableTags,
}: MultiSelectTagPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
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

  // Alert/Warning timeout auto-dismiss
  useEffect(() => {
    if (warning) {
      const timer = setTimeout(() => {
        setWarning(null);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [warning]);

  const handleToggleTag = (tag: string) => {
    setWarning(null);
    if (selectedTags.includes(tag)) {
      // Remove tag
      const updated = selectedTags.filter(t => t !== tag);
      onChange(updated);
    } else {
      // Add tag (limit to 3)
      if (selectedTags.length >= 3) {
        setWarning('分野タグは最大3つまで選択できます。');
        return;
      }
      onChange([...selectedTags, tag]);
    }
  };

  const handleRemoveTag = (tag: string) => {
    const updated = selectedTags.filter(t => t !== tag);
    onChange(updated);
  };

  return (
    <div ref={containerRef} className="relative w-full text-slate-800">
      {/* Selected tag badges preview */}
      <div className="flex flex-wrap gap-1.5 mb-2 min-h-[44px]">
        {selectedTags.map(tag => (
          <span
            key={tag}
            className="inline-flex items-center space-x-1 pl-2.5 pr-1.5 py-1 min-h-[44px] bg-blue-50 text-blue-800 border border-blue-200 rounded-lg text-xs font-bold shadow-xs hover:bg-blue-100 transition-colors"
          >
            <span>{tag}</span>
            <button
              type="button"
              onClick={() => handleRemoveTag(tag)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-blue-200/60 text-blue-600 hover:text-blue-900 transition-all cursor-pointer"
              title={`${tag}を削除`} aria-label={`${tag}を削除`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        ))}
        {selectedTags.length === 0 && (
          <span className="text-xs text-slate-500 italic py-1 self-center">選択されている分野はありません</span>
        )}
      </div>

      {/* Dropdown trigger button - iPad optimized at 44px height */}
      <button
        type="button"
        id="multi-tag-select-trigger"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white focus:ring-2 focus:ring-blue-500 hover:border-blue-300 transition-all text-xs font-bold text-slate-700 min-h-[44px] cursor-pointer"
      >
        <span>
          {selectedTags.length > 0 
            ? `${selectedTags.length}つの分野を選択中 (残り ${3 - selectedTags.length}つ)` 
            : '分野を選択してください (最大3つ)'}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Warning Toast/Banner, beautifully placed inside/above the selector */}
      {warning && (
        <div className="absolute left-0 right-0 -top-10 z-40 bg-amber-50 border border-amber-200 text-amber-900 text-xs py-2 px-3 rounded-xl flex items-center space-x-1.5 shadow-md animate-fade-in">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span className="font-bold">{warning}</span>
        </div>
      )}

      {/* Dropdown checklist popup with optimal iPad-friendly spacing */}
      {isOpen && (
        <div className="absolute left-0 right-0 mt-1 z-30 max-h-[250px] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl p-2 animate-fade-in scrollbar-thin">
          <p className="text-[10px] text-slate-500 font-bold px-3 py-1.5 uppercase tracking-wider border-b border-slate-100 mb-1">
            分野タグの一覧 (タップで選択/解除)
          </p>
          <div className="grid grid-cols-1 gap-0.5">
            {availableTags.map((tag) => {
              const isSelected = selectedTags.includes(tag);
              return (
                <button
                  type="button"
                  key={tag}
                  onClick={() => handleToggleTag(tag)}
                  className={`w-full flex items-center justify-between px-3 py-3 rounded-xl text-left transition-all hover:bg-slate-50 active:bg-slate-100 cursor-pointer min-h-[44px] ${
                    isSelected ? 'bg-blue-50/40 text-blue-800' : 'text-slate-700'
                  }`}
                >
                  <span className="text-xs font-semibold">{tag}</span>
                  {/* iPad-optimized check target with minimal layout clutter */}
                  <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                    isSelected 
                      ? 'bg-blue-600 border-blue-600 text-white' 
                      : 'border-slate-300 bg-white'
                  }`}>
                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
