/**
 * タブごとの「作業中」フラグの共有レジストリ。
 *
 * タブ切り替え時にスクロールを先頭へ戻すかどうかを App が判断するために使う。
 * 下書きやセッションなど、タブ内部の状態でしか分からない「作業中」は、
 * そのタブのコンポーネントが useEffect でここへ申告する。
 * 保持範囲はセッション内（モジュール変数）のみで、永続化はしない。
 */
const busyTabs = new Set<string>();

export function setTabBusy(tab: string, busy: boolean): void {
  if (busy) {
    busyTabs.add(tab);
  } else {
    busyTabs.delete(tab);
  }
}

export function isTabBusy(tab: string): boolean {
  return busyTabs.has(tab);
}
