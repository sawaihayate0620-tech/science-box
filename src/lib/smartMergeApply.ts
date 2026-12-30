import type { GistBackupPayload } from './githubGistSync';

/**
 * 合体結果の適用（App側の再合体を含む）と、その後の送信を1つの経路に束ねる（v407）。
 *
 * onMergeCloudData は適用待ち（スナップショット保存）の間に最新ローカルと
 * 再合体するため、画面に適用される内容は1回目の合体結果と違いうる。
 * 送信・署名・統計は必ず「適用された内容」を基準にする。1回目の合体結果を
 * 送ると、待ち中に入った編集がクラウドに残らず画面と食い違う（監査指摘4）。
 *
 * 戻り値: 適用されたペイロード。false は適用失敗（呼び出し側で中止）。
 * 旧形式の boolean true は1回目の合体結果がそのまま適用されたものとして扱う。
 */
export type MergeApplyResult = GistBackupPayload | boolean;

export async function applyMergedPayload(
  mergedPayload: GistBackupPayload,
  onMergeCloudData: (
    payload: GistBackupPayload,
    options?: { auto?: boolean }
  ) => Promise<MergeApplyResult> | MergeApplyResult,
  options?: { auto?: boolean }
): Promise<GistBackupPayload | null> {
  const applied = await onMergeCloudData(mergedPayload, options);
  if (!applied) return null;
  return applied === true ? mergedPayload : applied;
}

export async function applyMergedAndUpload<T>(args: {
  mergedPayload: GistBackupPayload;
  onMergeCloudData: (
    payload: GistBackupPayload,
    options?: { auto?: boolean }
  ) => Promise<MergeApplyResult> | MergeApplyResult;
  upload: (payload: GistBackupPayload) => Promise<T>;
  auto?: boolean;
}): Promise<GistBackupPayload> {
  const effective = await applyMergedPayload(args.mergedPayload, args.onMergeCloudData, {
    auto: args.auto,
  });
  if (!effective) throw new Error('合体結果を適用できませんでした');
  await args.upload(effective);
  return effective;
}
