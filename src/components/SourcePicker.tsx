import React, { useState, useMemo } from 'react';
import { School, Plus, X, Settings2, Sparkles, ChevronDown, ChevronUp, BookOpen, Clock } from 'lucide-react';
import { 
  DEFAULT_POPULAR_SOURCES, 
  QUICK_YEARS, 
  QUICK_CATEGORIES, 
  extractBaseUniversityName,
  getRegisteredSourcesWithStats,
  RegisteredSourceStat
} from '../lib/sourceStorage';
import { MathProblem } from '../types';

interface SourcePickerProps {
  value: string;
  onChange: (value: string) => void;
  availableSources?: string[];
  problems?: MathProblem[];
  onOpenManagement?: () => void;
  placeholder?: string;
  id?: string;
  label?: string;
}

export const SourcePicker: React.FC<SourcePickerProps> = ({
  value,
  onChange,
  availableSources = DEFAULT_POPULAR_SOURCES,
  problems = [],
  onOpenManagement,
  placeholder = '例: 東京大学 2024年 理系第1問',
  id = 'source-picker-input',
  label = '大学名・出典模試',
}) => {
  const [showHelpers, setShowHelpers] = useState(false);

  // 1. Exact sources as currently registered in existing problems (sorted by frequency)
  const registeredStats: RegisteredSourceStat[] = useMemo(() => {
    return getRegisteredSourcesWithStats(problems);
  }, [problems]);

  // 2. Base university names derived from registered problems AND user masters
  const candidateUniversities = useMemo(() => {
    const list = new Set<string>();

    // First: Base university names from actual registered problems
    for (const stat of registeredStats) {
      if (stat.baseUniversity) {
        list.add(stat.baseUniversity);
      }
    }

    // Second: Sources registered in custom masters / available sources
    for (const s of availableSources) {
      if (s && s.trim()) {
        list.add(s.trim());
      }
    }

    return Array.from(list).slice(0, 24);
  }, [registeredStats, availableSources]);

  // Current detected base university in the input
  const currentBaseUniv = useMemo(() => {
    return extractBaseUniversityName(value);
  }, [value]);

  // Handle clicking a registered full source (apply exactly as is)
  const handleSelectExactSource = (sourceText: string) => {
    onChange(sourceText);
  };

  // Handle clicking a base university chip
  const handleSelectUniversity = (univ: string) => {
    const trimmedVal = value.trim();
    if (!trimmedVal) {
      onChange(univ);
      return;
    }

    // If already starts with a known base university or another candidate, replace it
    if (currentBaseUniv && trimmedVal.startsWith(currentBaseUniv)) {
      const remainder = trimmedVal.slice(currentBaseUniv.length).trim();
      onChange(remainder ? `${univ} ${remainder}` : univ);
      return;
    }

    // If user clicked the same base university, don't duplicate
    if (trimmedVal.includes(univ)) {
      return;
    }

    // Otherwise, prepend
    onChange(`${univ} ${trimmedVal}`);
  };

  // Handle clicking a modifier chip (year, category, question number)
  const handleAppendModifier = (modifier: string) => {
    const trimmedVal = value.trim();
    if (!trimmedVal) {
      onChange(modifier);
      return;
    }

    // Check if replacing existing year (e.g. 2024年 -> 2025年)
    const yearMatch = modifier.match(/^\d{4}年$/);
    if (yearMatch) {
      const existingYearMatch = trimmedVal.match(/\b\d{4}年\b/);
      if (existingYearMatch) {
        onChange(trimmedVal.replace(existingYearMatch[0], modifier));
        return;
      }
    }

    // Check if replacing existing stream (理系 / 文系)
    if (modifier === '理系' || modifier === '文系') {
      if (trimmedVal.includes('理系') && modifier === '文系') {
        onChange(trimmedVal.replace('理系', '文系'));
        return;
      }
      if (trimmedVal.includes('文系') && modifier === '理系') {
        onChange(trimmedVal.replace('文系', '理系'));
        return;
      }
    }

    // Check if replacing question number (第1問 -> 第2問)
    const qMatch = modifier.match(/^第\d+問$/);
    if (qMatch) {
      const existingQMatch = trimmedVal.match(/第\d+問/);
      if (existingQMatch) {
        onChange(trimmedVal.replace(existingQMatch[0], modifier));
        return;
      }
    }

    // Avoid duplicate addition if already present
    if (trimmedVal.includes(modifier)) {
      return;
    }

    // Smoothly append with space
    onChange(`${trimmedVal} ${modifier}`);
  };

  return (
    <div className="space-y-2 w-full">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="block text-xs font-bold text-slate-700 flex items-center gap-1">
          <School className="w-3.5 h-3.5 text-blue-600" />
          <span>{label}</span>
          <span className="text-[10px] text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded font-semibold border border-blue-100">
            ワンタップ入力対応
          </span>
        </label>
        
        <div className="flex items-center space-x-1.5">
          {onOpenManagement && (
            <button
              type="button"
              onClick={onOpenManagement}
              className="text-[10.5px] text-slate-500 hover:text-blue-700 font-bold flex items-center gap-0.5 px-2 py-1 min-h-[44px] rounded hover:bg-slate-100 transition-colors cursor-pointer"
              title="出典マスターを一括管理"
            >
              <Settings2 className="w-3 h-3 text-slate-500" />
              <span>出典管理</span>
            </button>
          )}
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="text-[10px] text-slate-500 hover:text-red-600 flex items-center gap-0.5 px-2 py-1 min-h-[44px] rounded hover:bg-red-50 transition-colors cursor-pointer font-medium"
              title="入力をクリア"
            >
              <X className="w-3 h-3" />
              <span>クリア</span>
            </button>
          )}
        </div>
      </div>

      {/* Main text input field */}
      <div className="relative">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full min-h-[44px] text-xs sm:text-sm p-2.5 pr-12 rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all font-sans text-slate-800 shadow-2xs"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-600 rounded-full cursor-pointer"
            title="消去" aria-label="消去"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 1. DIRECT ONE-TAP REUSE: Exact registered problem sources (TOP PRIORITY) */}
      {registeredStats.length > 0 && (
        <div className="space-y-1 pt-0.5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-extrabold text-blue-900 flex items-center gap-1">
              <BookOpen className="w-3 h-3 text-blue-600" />
              <span>現在登録されている出典（タップでそのまま適用）:</span>
            </span>
            <span className="text-[10px] text-blue-600 font-bold bg-blue-50 px-1.5 py-0.2 rounded-full">
              {registeredStats.length}種類
            </span>
          </div>

          <div className="flex flex-wrap gap-1 max-h-[140px] overflow-y-auto scrollbar-thin p-1.5 bg-blue-50/70 rounded-xl border border-blue-200/80">
            {registeredStats.map((stat) => {
              const isExactMatch = value.trim() === stat.source.trim();
              return (
                <button
                  key={stat.source}
                  type="button"
                  onClick={() => handleSelectExactSource(stat.source)}
                  className={`text-[10.5px] font-bold px-2 py-1 min-h-[44px] rounded-lg border transition-all cursor-pointer select-none active:scale-95 flex items-center gap-1 ${
                    isExactMatch
                      ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                      : 'bg-white text-slate-800 border-blue-200/80 hover:bg-blue-100/60 hover:text-blue-900 hover:border-blue-300'
                  }`}
                  title={`「${stat.source}」をそのまま入力（現在登録: ${stat.count}問）`}
                >
                  <span>{stat.source}</span>
                  <span className={`text-[9px] px-1 py-0.2 rounded-full font-extrabold ${
                    isExactMatch ? 'bg-blue-700 text-blue-100' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {stat.count}問
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Base University Quick Chips & Expansion Helpers */}
      <div className="pt-0.5">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] font-extrabold text-slate-600 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-amber-500" />
            <span>大学名・模試マスター（自由組み合わせ）:</span>
          </span>
          <button
            type="button"
            onClick={() => setShowHelpers(!showHelpers)}
            className="text-[10px] text-blue-600 hover:text-blue-800 font-bold flex items-center gap-0.5 min-h-[44px] px-2 cursor-pointer"
          >
            <span>{showHelpers ? '年度・問数を閉じる' : '＋ 年度・問数・理文を追加'}</span>
            {showHelpers ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        {/* University chips wrap */}
        <div className="flex flex-wrap gap-1 max-h-[140px] overflow-y-auto scrollbar-thin p-1 bg-slate-50/90 rounded-xl border border-slate-200/80">
          {candidateUniversities.map((univ) => {
            const isMatch = value.includes(univ);
            return (
              <button
                key={univ}
                type="button"
                onClick={() => handleSelectUniversity(univ)}
                className={`text-[10.5px] font-bold px-2 py-1 min-h-[44px] rounded-lg border transition-all cursor-pointer select-none active:scale-95 ${
                  isMatch
                    ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {univ}
              </button>
            );
          })}
        </div>

        {/* Optional Expandable Helper Chips (Year, Stream, Question #) */}
        {showHelpers && (
          <div className="mt-1.5 p-2 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 animate-fadeIn">
            {/* Years */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[9.5px] font-bold text-slate-500 w-9 shrink-0">年度:</span>
              {QUICK_YEARS.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => handleAppendModifier(yr)}
                  className={`text-[10px] font-bold px-2 py-1 min-h-[44px] min-w-[44px] rounded-md border transition-all cursor-pointer ${
                    value.includes(yr)
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>

            {/* Categories & Question numbers */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[9.5px] font-bold text-slate-500 w-9 shrink-0">区分:</span>
              {QUICK_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleAppendModifier(cat)}
                  className={`text-[10px] font-bold px-2 py-1 min-h-[44px] min-w-[44px] rounded-md border transition-all cursor-pointer ${
                    value.includes(cat)
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SourcePicker;

