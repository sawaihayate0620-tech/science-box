/**
 * 上書き反映（受信合体の適用・ファイル取り込み・復元）で問題一覧が
 * 丸ごと入れ替わる時、表示中の問題をどうするかの判定（v300）。
 *
 * 受信合体の適用では preserveActiveProblem を立て、今開いている問題が
 * 合体後も残っていれば切り替えない（undefined を返す＝呼び出し側は
 * setActiveProblemId しないので、スクロールも動かない）。
 * 解説を読んでいる最中に自動受信が走って先頭の問題へ飛ぶ不具合
 * （2026-12-14 本人報告）の修正。
 *
 * ファイルからの上書き取り込み・復元では従来通り先頭の問題へ移る。
 * 開いている問題が合体後に消えている場合も先頭へ、空なら null。
 */
export function resolveActiveProblemIdOnOverwrite(
  importedProblems: Array<{ id: string }>,
  currentActiveProblemId: string | null,
  preserveActiveProblem: boolean
): string | null | undefined {
  if (
    preserveActiveProblem &&
    currentActiveProblemId &&
    importedProblems.some((p) => p.id === currentActiveProblemId)
  ) {
    return undefined;
  }
  return importedProblems.length > 0 ? importedProblems[0].id : null;
}
