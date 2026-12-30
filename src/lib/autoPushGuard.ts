/**
 * 受信後の自動送信ガード（v407、監査指摘4）。
 *
 * 旧ガードは「受信2分以内に問題数が増えたら止める」時間制で、2分過ぎると
 * 削除済みの復活分を自動送信してしまった。時間ではなく中身で判定する:
 * 受信合体の結果に無く、削除墓標のある問題が端末に残っている間は
 * 自動送信しない。墓標の無い正規の新規追加は止めないので、通常の
 * 自動送信が止まりっぱなしにはならない。復活分を取り除くか、手動送信・
 * 再受信で基準が更新されれば解消する。
 */
export interface PullBaseline {
  problemIds: Set<string>;
  tombstoneIds: Set<string>;
}

export function decideAutoPushAfterPull(args: {
  isAuto?: boolean;
  baseline: PullBaseline | null;
  currentProblemIds: string[];
}): { blocked: boolean; revivedIds: string[] } {
  if (!args.isAuto || !args.baseline) return { blocked: false, revivedIds: [] };
  const revivedIds = args.currentProblemIds.filter(
    (id) => args.baseline!.tombstoneIds.has(id) && !args.baseline!.problemIds.has(id)
  );
  return { blocked: revivedIds.length > 0, revivedIds };
}
