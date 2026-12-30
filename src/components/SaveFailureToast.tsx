import React, { useEffect, useState } from 'react';
import {
  SaveFailureNotice,
  clearSaveFailure,
  subscribeSaveFailure,
} from '../lib/saveNotice';

/**
 * 保存失敗バナー（A1対応）。
 * 画面下部に重ねて表示し、作業はブロックしない。「再試行」で保存し直し、
 * 成功すれば自動で消える。閉じることもできる（失敗自体は次の保存成功まで
 * データに残る可能性があるため、文言で明示する）。
 */
export default function SaveFailureToast() {
  const [notice, setNotice] = useState<SaveFailureNotice | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => subscribeSaveFailure(setNotice), []);

  if (!notice) return null;

  const handleRetry = async () => {
    if (!notice.retry || retrying) return;
    setRetrying(true);
    try {
      const ok = await notice.retry();
      if (ok) {
        clearSaveFailure(notice.label);
      }
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-[120] w-[min(92vw,30rem)] -translate-x-1/2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 shadow-lg">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-red-800">保存に失敗しました</p>
          <p className="mt-0.5 text-xs leading-relaxed text-red-700">
            {notice.label}を端末に保存できませんでした。このまま閉じると、変更が消える可能性があります。空き容量を確認して、再試行してください。
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          {notice.retry && (
            <button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {retrying ? '再試行中…' : '再試行'}
            </button>
          )}
          <button
            type="button"
            onClick={() => clearSaveFailure()}
            className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-red-700"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
