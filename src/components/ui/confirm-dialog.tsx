import React, { useEffect, useRef, useState } from 'react';

/**
 * アプリ共通の確認ダイアログ（window.confirm の置き換え）。
 *
 * 使い方:
 *   if (!(await confirmDialog('削除しますか？', { confirmText: '削除する', danger: true }))) return;
 *
 * ConfirmDialogHost を App のルートに1つだけ置く。呼び出しはキューに入り、
 * 1件ずつ順番に表示される。閉じる・キャンセル・Esc・外側タップは false を返す。
 *
 * v409: Radix Dialog のフォーカス／ポインター層を外し、他のモーダルと同じ
 * 素の固定オーバーレイにした。iPad Safari で「替える」を押しても反応しない
 * 報告への対策で、ボタンは44px以上・押下時の縮小なし（端を押した時に
 * ボタンが指の下から逃げない）・touch-manipulation にする。あわせて、
 * 閉じる描画を先に済ませてから呼び出し側の処理（問題の差し替え・再描画・
 * 同期署名など）を始める。重い処理が先に走ると、押したのにダイアログが
 * 残ったまま固まって見えるため。
 */

export interface ConfirmOptions {
  message: string;
  title?: string;
  confirmText?: string;
  cancelText?: string;
  /** true で確認ボタンを赤くする（削除・破棄などの取り消せない操作） */
  danger?: boolean;
}

interface ConfirmRequest {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

const queue: ConfirmRequest[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

/**
 * 次の描画が終わってからコールバックを呼ぶ。タブが隠れている等で
 * requestAnimationFrame が来ない場合も、短い待ち時間で必ず進める。
 */
export function resolveAfterPaint(callback: () => void): void {
  let settled = false;
  const run = () => {
    if (settled) return;
    settled = true;
    callback();
  };
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      window.setTimeout(run, 0);
    });
    window.setTimeout(run, 120);
  } else {
    setTimeout(run, 0);
  }
}

export function confirmDialog(options: ConfirmOptions | string): Promise<boolean> {
  const opts = typeof options === 'string' ? { message: options } : options;
  return new Promise<boolean>((resolve) => {
    queue.push({ options: opts, resolve });
    emit();
  });
}

export function ConfirmDialogHost() {
  const [active, setActive] = useState<ConfirmRequest | null>(null);
  const activeRef = useRef<ConfirmRequest | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const check = () => {
      if (!activeRef.current && queue.length > 0) {
        const next = queue[0];
        activeRef.current = next;
        setActive(next);
      }
    };
    listeners.add(check);
    check();
    return () => {
      listeners.delete(check);
    };
  }, []);

  const finish = (value: boolean) => {
    const req = activeRef.current;
    if (!req) return;
    const idx = queue.indexOf(req);
    if (idx >= 0) queue.splice(idx, 1);
    activeRef.current = null;
    setActive(null);
    // ダイアログが閉じた描画を先に見せてから、呼び出し側の処理を始める。
    resolveAfterPaint(() => {
      req.resolve(value);
      emit();
    });
  };

  // Esc でキャンセル、表示中は背面スクロールを止め、初期フォーカスは
  // 安全側の「やめる」側に置く（Enter 連打で破壊的操作が進まない）。
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    cancelButtonRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
    // finish は activeRef だけを見る安定した処理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!active) return null;
  const opts = active.options;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-4 animate-fadeIn"
      onClick={() => finish(false)}
    >
      <div
        id="app-confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-confirm-title"
        aria-describedby="app-confirm-message"
        className="grid w-full max-w-sm gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl animate-scaleIn"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-col gap-1.5 text-left">
          <h2 id="app-confirm-title" className="text-base font-extrabold text-slate-900">
            {opts.title ?? '確認'}
          </h2>
          <p
            id="app-confirm-message"
            className="whitespace-pre-wrap text-sm leading-relaxed text-slate-600"
          >
            {opts.message}
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelButtonRef}
            type="button"
            id="app-confirm-cancel-btn"
            onClick={() => finish(false)}
            className="min-h-11 touch-manipulation rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 cursor-pointer"
          >
            {opts.cancelText ?? 'キャンセル'}
          </button>
          <button
            type="button"
            id="app-confirm-ok-btn"
            onClick={() => finish(true)}
            className={`min-h-11 touch-manipulation rounded-xl px-5 py-2.5 text-sm font-extrabold text-white shadow-2xs transition-colors cursor-pointer ${
              opts.danger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {opts.confirmText ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}
