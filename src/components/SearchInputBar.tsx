import React, { useState, useEffect, memo } from 'react';
import { X } from 'lucide-react';
import PixelIcon from './PixelIcon';

export interface SearchInputBarProps {
  id?: string;
  value?: string;
  placeholder?: string;
  onSearch: (value: string) => void;
  onClear?: () => void;
  buttonText?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  inputClassName?: string;
  buttonClassName?: string;
  containerClassName?: string;
  autoFocus?: boolean;
}

export const SearchInputBar = memo(function SearchInputBar({
  id,
  value = '',
  placeholder = '検索語を入力 (Enterで確定)...',
  onSearch,
  onClear,
  buttonText = '検索',
  size = 'md',
  className = '',
  inputClassName = '',
  buttonClassName = '',
  containerClassName = '',
  autoFocus = false,
}: SearchInputBarProps) {
  // Local state isolates typing keystrokes completely from heavy parent re-renders
  const [localText, setLocalText] = useState(value);

  // Sync external changes (e.g., when parent resets or one-tap filters by university/tag)
  useEffect(() => {
    setLocalText(value);
  }, [value]);

  const handleExecute = () => {
    onSearch(localText.trim());
  };

  const handleClear = () => {
    setLocalText('');
    if (onClear) {
      onClear();
    } else {
      onSearch('');
    }
  };

  const isSmall = size === 'sm';
  const isLarge = size === 'lg';

  const padLeft = isSmall ? 'pl-9' : isLarge ? 'pl-11' : 'pl-10';
  const padRight = isSmall ? 'pr-7' : isLarge ? 'pr-9' : 'pr-8';
  const py = isSmall ? 'py-1.5' : isLarge ? 'py-3' : 'py-2 sm:py-2.5';
  const textSize = isSmall ? 'text-base sm:text-xs' : isLarge ? 'text-base' : 'text-base sm:text-sm';
  const iconSize = isSmall ? 'w-3.5 h-3.5' : isLarge ? 'w-4 h-4' : 'w-4 h-4';
  const btnPx = isSmall ? 'px-2.5 py-1.5' : isLarge ? 'px-4 py-3' : 'px-3.5 py-2 sm:py-2.5';
  const rounded = isSmall ? 'rounded-lg' : 'rounded-xl';

  return (
    <div className={`flex items-center gap-1.5 ${containerClassName}`}>
      <div className={`relative flex-1 flex items-center ${className}`}>
        <span className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none">
          <PixelIcon name="search" size={isSmall ? 18 : 22} />
        </span>
        <input
          type="text"
          id={id}
          value={localText}
          autoFocus={autoFocus}
          onChange={(e) => setLocalText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleExecute();
            }
          }}
          placeholder={placeholder}
          className={`w-full ${padLeft} ${padRight} ${py} ${textSize} ${rounded} border border-slate-200 focus:outline-hidden focus:ring-2 focus:ring-orange-500/30 bg-slate-50 focus:bg-white text-slate-800 placeholder:text-slate-500 font-sans transition-colors ${inputClassName}`}
        />
        {localText && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 p-0.5 rounded-full hover:bg-slate-200/60 transition-colors cursor-pointer"
            title="検索語をクリア" aria-label="検索語をクリア"
          >
            <X className={iconSize} />
          </button>
        )}
      </div>

      <button
        type="button"
        id={id ? `${id}-submit-btn` : undefined}
        onClick={handleExecute}
        className={`${btnPx} bg-orange-700 hover:bg-orange-800 active:scale-95 text-white font-extrabold ${textSize} ${rounded} shadow-2xs transition-all flex items-center gap-1 shrink-0 cursor-pointer ${buttonClassName}`}
        title="検索を実行"
      >
        <PixelIcon name="search" size={isSmall ? 16 : 20} />
        <span>{buttonText}</span>
      </button>
    </div>
  );
});
