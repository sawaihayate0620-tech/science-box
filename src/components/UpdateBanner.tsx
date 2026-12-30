import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

/**
 * 新しい版が出た時の更新の帯（v262）。
 * ホーム画面ウェブアプリでは「完全に閉じて開き直す」まで新版にならないため、
 * Service Worker の差し替え（main.tsx が検知して shisou:update-available を発火）を
 * 受けて帯を出し、タップでその場で再読み込みする。
 * 勝手には再読み込みしない（解いてる途中を邪魔しない）。閉じたらこのセッションでは出さない。
 */
const DISMISSED_KEY = 'science_update_dismissed';

export default function UpdateBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onUpdate = () => {
      try {
        if (sessionStorage.getItem(DISMISSED_KEY) === '1') return;
      } catch {
        // sessionStorage が使えなくても帯は出す
      }
      setVisible(true);
    };
    window.addEventListener('shisou:update-available', onUpdate);
    return () => window.removeEventListener('shisou:update-available', onUpdate);
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // 保存できなくても閉じる
    }
    setVisible(false);
  };

  const reload = () => {
    try {
      sessionStorage.removeItem(DISMISSED_KEY);
    } catch {
      // 無視
    }
    window.location.reload();
  };

  return (
    <div
      id="update-banner"
      className="fixed left-1/2 z-[70] -translate-x-1/2 no-print"
      style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)', width: 'min(92vw, 26rem)' }}
    >
      <div className="flex items-center gap-2 rounded-2xl bg-slate-900/95 text-white pl-4 pr-2 py-2 shadow-xl border border-slate-700 animate-in fade-in slide-in-from-top-2 duration-200">
        <span className="flex-1 text-xs font-bold">新しい版があります。</span>
        <button
          type="button"
          id="update-banner-reload"
          onClick={reload}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-700 hover:bg-orange-800 text-white text-xs font-black cursor-pointer active:scale-95 transition-all"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          更新する
        </button>
        <button
          type="button"
          id="update-banner-close"
          onClick={dismiss}
          aria-label="閉じる"
          className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-700 cursor-pointer active:scale-95 transition-all"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
