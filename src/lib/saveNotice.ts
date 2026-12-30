/**
 * 保存失敗の通知（A1対応）
 *
 * これまで保存失敗は console.error で握り潰され、ユーザーは「保存できた」と
 * 思ったまま作業を続け、再読み込みや別端末で巻き戻って初めて気づいていた。
 * 保存系モジュールはこのモジュール経由で失敗を知らせ、画面側
 * （SaveFailureToast）が作業を邪魔しないバナー＋再試行導線を出す。
 *
 * lib 層から React を持ち込まないための最小の pub/sub。
 */

export interface SaveFailureNotice {
  /** 失敗した保存の説明（例: 「問題データの保存」） */
  label: string;
  /** 再試行アクション（任意）。成功したら通知は自動で消える */
  retry?: () => Promise<boolean>;
  /** 発生時刻（同種の失敗をまとめる用） */
  at: number;
}

type Listener = (notice: SaveFailureNotice | null) => void;

let current: SaveFailureNotice | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  listeners.forEach((fn) => {
    try {
      fn(current);
    } catch {
      // 通知先の例外で保存処理自体を巻き込まない
    }
  });
}

/** 保存失敗を知らせる。連続失敗は最新の1件に集約される */
export function notifySaveFailure(label: string, retry?: () => Promise<boolean>): void {
  current = { label, retry, at: Date.now() };
  emit();
}

/**
 * 保存が成功したら、表示中の失敗通知を消す。
 * label を渡した場合は、その保存の通知だけを消す（v289: 無関係な
 * コレクションの保存成功で、別の保存失敗の通知まで消えてしまっていた）。
 * label 無しは「閉じる」操作用に無条件で消す。
 */
export function clearSaveFailure(label?: string): void {
  if (current !== null && (label === undefined || current.label === label)) {
    current = null;
    emit();
  }
}

export function subscribeSaveFailure(fn: Listener): () => void {
  listeners.add(fn);
  fn(current);
  return () => {
    listeners.delete(fn);
  };
}
