/**
 * 通知の設定（v264）。「その他」シートの中に置く。
 * 巡回の新着／復習リマインドのオンオフと復習時刻、通知の有効化・停止。
 */
import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import PixelIcon from './PixelIcon';
import {
  disableNotifications,
  enableNotifications,
  getCurrentSubscription,
  loadNotificationPrefs,
  notificationSupport,
  syncNotificationPrefs,
  MAX_REVIEW_TIMES,
  type NotificationPrefs,
} from '../lib/pushNotifications';

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const support = notificationSupport();

  useEffect(() => {
    let cancelled = false;
    getCurrentSubscription()
      .then((sub) => {
        if (!cancelled) setSubscribed(!!sub);
      })
      .catch(() => {
        if (!cancelled) setSubscribed(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const updatePrefs = (next: NotificationPrefs) => {
    setPrefs(next);
    void syncNotificationPrefs(next);
  };

  const handleEnable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await enableNotifications(prefs);
      setSubscribed(true);
      setMessage('通知を受け取れるようになりました');
    } catch (err: any) {
      setMessage(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await disableNotifications();
      setSubscribed(false);
      setMessage('通知を止めました');
    } catch (err: any) {
      setMessage(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const toggleRow = (
    id: string,
    label: string,
    checked: boolean,
    onChange: (value: boolean) => void,
  ) => (
    <label
      htmlFor={id}
      className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl text-sm text-slate-700 font-bold cursor-pointer hover:bg-slate-50"
    >
      <span>{label}</span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-5 h-5 accent-orange-500 cursor-pointer"
      />
    </label>
  );

  return (
    <div id="notification-settings" className="px-1 py-1">
      <div className="flex items-center gap-2 px-2 pt-1 pb-1">
        <span className={subscribed ? '' : 'opacity-50 grayscale'}>
          <PixelIcon name="bell" size={24} tile />
        </span>
        <span className="text-sm font-extrabold text-slate-800">通知</span>
        <span id="notification-status" className="text-[11px] font-bold text-slate-500">
          {subscribed === null ? '確認中…' : subscribed ? '受け取り中' : '未設定'}
        </span>
      </div>

      {support === 'needs-home-screen' && (
        <p id="notification-home-screen-guide" className="px-3 py-2 text-xs leading-relaxed text-slate-500">
          iPhoneでは、ホーム画面に追加してそこから開いた時に通知を受け取れます。
          Safariの共有ボタンから「ホーム画面に追加」して、追加したアイコンから開いてください。
        </p>
      )}
      {support === 'unsupported' && (
        <p className="px-3 py-2 text-xs leading-relaxed text-slate-500">
          この端末・ブラウザは通知に対応していません。
        </p>
      )}

      {support === 'supported' && !subscribed && (
        <button
          type="button"
          id="notification-enable-btn"
          disabled={busy}
          onClick={handleEnable}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-extrabold bg-orange-700 text-white cursor-pointer active:scale-[0.99] transition-all disabled:opacity-50"
        >
          <PixelIcon name="bell" size={20} />
          通知を受け取る
        </button>
      )}
      {support === 'supported' && subscribed && (
        <button
          type="button"
          id="notification-disable-btn"
          disabled={busy}
          onClick={handleDisable}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all disabled:opacity-50"
        >
          通知を止める
        </button>
      )}

      {toggleRow('notification-patrol-toggle', '巡回の新着（講評が届いたら）', prefs.patrol, (v) =>
        updatePrefs({ ...prefs, patrol: v }),
      )}
      {toggleRow('notification-review-toggle', '復習のリマインド', prefs.review, (v) =>
        updatePrefs({ ...prefs, review: v }),
      )}
      <div className="w-full px-3 py-2 rounded-xl text-sm text-slate-700 font-bold">
        <div className="flex items-center justify-between">
          <span>復習を知らせる時刻</span>
          <button
            type="button"
            id="notification-review-time-add"
            disabled={prefs.reviewTimes.length >= MAX_REVIEW_TIMES}
            onClick={() => {
              const candidates = ['12:30', '19:00', '21:00', '08:00', '18:00', '20:00'];
              const next = candidates.find((c) => !prefs.reviewTimes.includes(c)) || '09:00';
              if (prefs.reviewTimes.includes(next)) return;
              const reviewTimes = [...prefs.reviewTimes, next].sort();
              updatePrefs({ ...prefs, reviewTimes, reviewTime: reviewTimes[0] });
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-700 text-xs font-extrabold cursor-pointer active:scale-95 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            時刻を追加
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2" data-testid="notification-review-times">
          {prefs.reviewTimes.map((time, i) => (
            <span key={`${time}-${i}`} className="flex items-center gap-1 pl-1 pr-1 py-0.5 rounded-lg border border-slate-200 bg-white">
              <input
                id={i === 0 ? 'notification-review-time' : undefined}
                data-testid={`notification-review-time-${i}`}
                type="time"
                value={time}
                onChange={(e) => {
                  const value = e.target.value;
                  if (!value) return;
                  if (prefs.reviewTimes.some((t, j) => j !== i && t === value)) {
                    setMessage('同じ時刻は重ねて登録できません');
                    return;
                  }
                  setMessage(null);
                  const reviewTimes = prefs.reviewTimes
                    .map((t, j) => (j === i ? value : t))
                    .sort();
                  updatePrefs({ ...prefs, reviewTimes, reviewTime: reviewTimes[0] });
                }}
                className="px-1 py-1 text-sm font-bold text-slate-700 bg-transparent"
              />
              {prefs.reviewTimes.length > 1 && (
                <button
                  type="button"
                  data-testid={`notification-review-time-remove-${i}`}
                  aria-label={`${time}を削除`}
                  onClick={() => {
                    const reviewTimes = prefs.reviewTimes.filter((_, j) => j !== i);
                    updatePrefs({ ...prefs, reviewTimes, reviewTime: reviewTimes[0] });
                  }}
                  className="p-1 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      </div>
      {message && (
        <p id="notification-message" className="px-3 py-1 text-xs leading-relaxed text-slate-500">
          {message}
        </p>
      )}
    </div>
  );
}
