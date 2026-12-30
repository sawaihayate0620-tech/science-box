/**
 * 自動送信のまとめ待ち（デバウンス）。
 *
 * 編集のたびにすぐ送ると、1回の送信で最低3回（変わったファイル＋
 * manifest＋meta）の KV 書き込みを消費し、開発・検証が重なる日に
 * 無料枠（書き込み1,000回/日）に近づいた（2026-12-13 に894回）。
 * そのため編集が止まってから30秒待って1回だけ送る（2026-12-14 本人決定）。
 * 待ちの間に追加編集が来たらタイマーを延ばす。
 * 画面を離れる時（flush）と手動送信（immediate）は待ちを飛ばしてすぐ送る。
 */
export const AUTO_SYNC_DEBOUNCE_MS = 30_000;

export interface AutoSyncDebouncer {
  /** 編集があった。immediate なら今すぐ、それ以外は手が止まって delayMs 後に onFire。 */
  trigger: (options?: { immediate?: boolean }) => void;
  /** 待機中の送信があれば今すぐ実行して true、無ければ false。 */
  flush: () => boolean;
  /** 待機中の送信を取り消す（実行しない）。 */
  cancel: () => void;
  isPending: () => boolean;
}

export function createAutoSyncDebouncer(
  onFire: () => void,
  delayMs: number = AUTO_SYNC_DEBOUNCE_MS
): AutoSyncDebouncer {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return {
    trigger: (options) => {
      clear();
      if (options?.immediate) {
        onFire();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        onFire();
      }, delayMs);
    },
    flush: () => {
      if (timer === null) return false;
      clear();
      onFire();
      return true;
    },
    cancel: clear,
    isPending: () => timer !== null,
  };
}
