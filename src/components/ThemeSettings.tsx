/**
 * テーマの切り替え（v387）。「その他」シートの中に置く。
 * 選んだ瞬間に全体へ反映され、選択は端末ごとに覚える（同期しない）。
 */
import { Check } from 'lucide-react';
import { THEME_OPTIONS, saveTheme, useTheme } from '../lib/theme';
import PixelIcon from './PixelIcon';

export default function ThemeSettings() {
  const theme = useTheme();
  return (
    <div className="px-1 py-1" data-testid="theme-settings">
      <p className="text-xs font-extrabold text-slate-500 px-2 pb-1.5">テーマ</p>
      <div className="flex gap-2">
        {THEME_OPTIONS.map((option) => {
          const selected = theme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              id={`theme-option-${option.id}`}
              aria-pressed={selected}
              onClick={() => saveTheme(option.id)}
              className={`flex-1 min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-xl border text-left cursor-pointer active:scale-[0.99] transition-all ${
                selected
                  ? 'border-orange-700 bg-orange-50 text-slate-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <PixelIcon name="home" size={22} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-extrabold leading-tight">{option.label}</span>
                <span className="block text-[11px] font-bold text-slate-500 leading-tight">{option.note}</span>
              </span>
              {selected && <Check className="w-4 h-4 shrink-0 text-orange-700" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
