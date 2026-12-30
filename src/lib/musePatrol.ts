/**
 * Muse 巡回（専用アカウントの Muse が毎日21時にアプリへ入って記録を読み、
 * フィードバックを書き込む仕組み）のアプリ側データ。
 *
 * 設計（2026-11-26 ユーザー決定）:
 * - 読む対象は保管庫の記録（メモ演習＋本番セット）が中心＋ミス記録。
 * - 書き込み先は2つだけ:
 *   1. 記録への「短評」: 採点のやり直しはしない。その記録をユーザーの
 *      歴史の中に置くコメント（過去とのつながり／前回からの変化／
 *      ミス記録に残す価値のある箇所の拾い上げ）だけ。
 *   2. 「Museのミスノート」: 巡回ごとの日記エントリ（積み上げ式）と、
 *      パターン一覧（毎回更新される生きたリスト）の2層。
 * - 新しい記録が無い日は巡回しても何も書かない（空エントリを作らない）。
 * - 「どこまで見たか」の印（lastSeenRecordAt）はこのドキュメントに持つ。
 *
 * 保存は localStorage、端末間共有は Gist の muse_patrol.json。
 * ドキュメントは1つだけを保持する。マージは:
 * - エントリ・短評は ID の和集合（削除は墓標リストで伝播させる）
 * - パターン一覧は patternsUpdatedAt が新しい方のテキストを採用
 * - 復習トピックは新しい方のセットを採用し、差し替え前のセットは
 *   topicHistory へ退避する（v198〜。履歴は和集合で持ち、消さない）
 * - 見た印・最終巡回日時は大きい方（新しい方）を採用
 */

import {
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
  type CollectionCountOf,
} from './dexieCollection';
import {
  sanitizeGroupProblemLinkChanges,
  type GroupProblemLinkChange,
} from './noteAnnotations';
import {
  SCIENCE_PATROL_INSTRUCTIONS_SEED_AT,
  SCIENCE_PATROL_INSTRUCTIONS_TEXT,
  SCIENCE_PATROL_INSTRUCTIONS_VERSION,
} from './sciencePatrolInstructions';

export type MusePatrolAuthor = 'muse' | 'user';

export interface MusePatrolEntry {
  /** エントリID（端末・時刻・乱数で一意化） */
  id: string;
  /** 書かれた日時 ISO */
  createdAt: string;
  /** 日記本文（Markdown） */
  body: string;
  /** 書いた人（muse=巡回 Muse / user=颯本人）。旧データは muse 扱い */
  author: MusePatrolAuthor;
}

export interface MusePatrolRecordComment {
  id: string;
  /** 対象の保管庫記録（CorrectionRecord）の ID */
  recordId: string;
  createdAt: string;
  /** 短評本文（Markdown） */
  body: string;
  /** 書いた人（muse=巡回 Muse / user=颯本人）。旧データは muse 扱い */
  author: MusePatrolAuthor;
  /**
   * 対象の問題ID（2026-11-26 v104〜）。短評は問題ごとに分けて書くのが原則で、
   * その問題のセクションの下に表示される。未設定は「回全体への一言」。
   */
  problemId?: string;
  /** 書いた時点の問題タイトル（表示の保険。表示は原則として現在のタイトルを引く） */
  problemTitle?: string;
  /**
   * 過去の記録・問題へのリンク（2026-11-27 v114〜）。
   * 「11/25の記録と同型」のような繋がりを文章の日付だけで済ませず、
   * タップで保管庫のその場所へ飛べる形で持つ。
   */
  related?: MusePatrolCommentRelated[];
}

/** 短評に添付する、過去の記録・問題へのリンク1件 */
export interface MusePatrolCommentRelated {
  /** 対象の保管庫記録の ID */
  recordId: string;
  /** 対象の問題ID（無ければ記録全体へのリンク） */
  problemId?: string;
  /** 書いた時点の問題タイトル（表示の保険） */
  problemTitle?: string;
  /** 何が同じか・どう繋がるかの短い補足（任意） */
  note?: string;
}

/** ミス記録への書き込み（2026-11-27 v116〜）。問題ごとに書く長めの文章。
 * 短評（記録＝回へのコメント）とは別物として、ノート内でも分けて表示する。
 * 中身: 詰まった瞬間の再構成／なぜそうなったか（分からなければ質問として残す）／
 * 他の問題のミス記録とのつながり／次はどうする（案）。 */
export interface MusePatrolProblemNote {
  id: string;
  /** 対象の問題ID */
  problemId: string;
  /** 書いた時点の問題タイトル（表示の保険） */
  problemTitle?: string;
  createdAt: string;
  /** 本文（Markdown・数式可） */
  body: string;
  /** 書いた人（muse=巡回 Muse / user=颯本人） */
  author: MusePatrolAuthor;
  /** 解説の該当箇所への目印：章見出し（v417〜、任意。目印なし旧記録は従来通り） */
  explanationSectionTitle?: string;
  /** 解説の該当箇所への目印：解説本文の正確な引用（v417〜、任意） */
  explanationQuote?: string;
}

/**
 * Museとのトークの発言1件（2026-11-27 ユーザー要望）。
 * 個別の問題ではなく、全体の話・相談のための往復欄。時系列の素のリストで、
 * 返信は「次の発言」として積む（入れ子の返信は使わない）。
 */
export interface MusePatrolTalkMessage {
  id: string;
  createdAt: string;
  /** 本文（Markdown・数式可） */
  body: string;
  /** 書いた人（muse=巡回 Muse / user=颯本人） */
  author: MusePatrolAuthor;
  /** 問題の画面から聞いた時の対象問題ID（v208〜。任意項目） */
  problemId?: string;
  /** 書いた時点の問題タイトル（表示の保険） */
  problemTitle?: string;
}

/** 君宛て受信箱の種類（v208〜） */
export type MuseInboxKind = 'comments' | 'entries' | 'talk' | 'proposals' | 'recommendations' | 'sideMemo' | 'explanations';

/** 種類ごとの「最後に見た時刻」。未設定の種類は基準未確定として未読に数えない */
export type MuseInboxSeenAt = Partial<Record<MuseInboxKind, string>>;

/** おすすめの根拠になった関連問題1件 */
export interface MusePatrolRecommendationRelated {
  problemId: string;
  /** 書いた時点の問題タイトル */
  problemTitle: string;
  /** 根拠の明記: いつの・どの記録（ミス記録／メモ／演習）から選んだか */
  note: string;
}

/** 巡回が選ぶ「次のおすすめ」1件 */
export interface MusePatrolRecommendation {
  problemId: string;
  /** 書いた時点の問題タイトル */
  problemTitle: string;
  /** どういう問題か（テーマ）を Muse が付け直した一言。タイトルを補足する */
  displayTitle?: string;
  /** なぜこれか（1行） */
  reason: string;
  /** weakness=弱点パターン寄り / similar=最近詰まった問題の類題 */
  kind: 'weakness' | 'similar';
  /** 根拠になった関連問題（複数可・タップで開ける） */
  related?: MusePatrolRecommendationRelated[];
  createdAt: string;
}

/** 巡回が選ぶ「復習トピック」の代表問題（タップで開ける） */
export interface MusePatrolTopicProblem {
  problemId: string;
  /** 書いた時点の問題タイトル */
  problemTitle: string;
}

/** 巡回が選ぶ「復習トピック」1件（問題単位でなく、パターン・分野の単位のおすすめ） */
export interface MusePatrolTopicRecommendation {
  /** トピック名（パターン一覧・問題の分野・経験則ノートのトピック名から取る） */
  name: string;
  /** なぜこのトピックか（どのパターン・記録からか。1〜2行） */
  reason: string;
  /** そのトピックを復習できる代表問題（最大3問） */
  problems?: MusePatrolTopicProblem[];
  createdAt: string;
}

/**
 * 過去の復習トピックの履歴1件（v198〜）。
 * 復習トピックは巡回ごとに丸ごと入れ替わるため、差し替え前のセットを
 * アプリ側のマージがここへ退避する（巡回はこの欄を書かない・消さない）。
 * キーはそのセット自身の topicsUpdatedAt で、和集合マージで重複を吸収する。
 */
export interface MusePatrolTopicHistoryEntry {
  /** そのセット自身の topicRecommendationsUpdatedAt（履歴のキー） */
  topicsUpdatedAt: string;
  /** アプリが履歴へ移した日時 ISO */
  archivedAt: string;
  /** その回の復習トピック（最大3件） */
  topics: MusePatrolTopicRecommendation[];
}

/** おすすめの「やった」判定に使う記録の最小形（CorrectionRecord がそのまま入る） */
export interface RecommendationDoneRecordLike {
  id: string;
  createdAt: string;
  kind: 'memo-exercise' | 'single' | 'exam-set';
  problemIds: string[];
}

/** おすすめ1件の「やった」情報（記録から自動判定した結果） */
export interface RecommendationDoneInfo {
  recordId: string;
  /** やった記録の日付ラベル（例: 11/27） */
  dateLabel: string;
  /** やった記録の種類ラベル（例: メモ演習） */
  kindLabel: string;
}

/**
 * おすすめ問題を「やった」かどうかを、保管庫の記録から自動で判定する
 * （2026-11-27 ユーザー決定: 本人が押す印は作らず、記録から自動で出す）。
 * おすすめが選ばれた日時以降の記録にその問題が含まれていれば「やった」。
 * 複数あれば一番古い（最初にやった）記録を返す。無ければ null。
 */
export function findRecommendationDone(
  recommendation: MusePatrolRecommendation,
  records: RecommendationDoneRecordLike[],
  recommendationsUpdatedAt?: string | null,
): RecommendationDoneInfo | null {
  const baseline = recommendation.createdAt || recommendationsUpdatedAt || '';
  const matches = records
    .filter((r) => r.problemIds.includes(recommendation.problemId))
    .filter((r) => !baseline || r.createdAt >= baseline)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  const first = matches[0];
  if (!first) return null;
  const d = new Date(first.createdAt);
  const dateLabel = Number.isNaN(d.getTime())
    ? first.createdAt
    : d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
  const kindLabel =
    first.kind === 'exam-set' ? '本番セット' : first.kind === 'single' ? '1問演習' : '設計図演習';
  return { recordId: first.id, dateLabel, kindLabel };
}

/** 日記エントリ・短評への返信（双方向のやり取り用） */
export interface MusePatrolReply {
  id: string;
  /** 返信先の種類 */
  targetType: 'entry' | 'comment' | 'problemNote';
  /** 返信先のエントリID／短評ID */
  targetId: string;
  author: MusePatrolAuthor;
  createdAt: string;
  body: string;
  /** 引用返信の引用文（選択した箇所の Markdown）。引用なしの返信では未設定 */
  quote?: string;
}

/**
 * Issue下書き（2026-11-27 v127〜、Issue #24）。
 * 巡回中に見つけたアプリの不具合・改善点を、その場で GitHub Issue 化の
 * 下書きとして残すためのもの。記録の全文は含めず、場面・再現条件・
 * 期待する挙動だけを持つ。タイトルは保存時に「[巡回AI] 」を自動付与する。
 */
export interface MusePatrolIssueDraft {
  id: string;
  createdAt: string;
  author: MusePatrolAuthor;
  /** タイトル（「[巡回AI] 」接頭辞つき） */
  title: string;
  /** 起きた場面 */
  scene: string;
  /** 再現条件 */
  repro: string;
  /** 期待する挙動 */
  expected: string;
}

/**
 * 巡回ヘルスチェックの記録（2026-11-27 v127〜、Issue #25）。
 * 巡回終了時に「異常があった回」だけを小さく残す。正常な回は記録しない。
 * 異常の定義: 送信が上書き防止で止まった／未対応Inbox残数>0／未見残数>0／
 * 終了フローの送信試行が2回以上／前回セッションが未終了のまま残っていた。
 */
export interface MusePatrolHealthLog {
  id: string;
  createdAt: string;
  /** 巡回が終了した日時 ISO */
  endedAt: string;
  /** 正常終了なら true（異常ログは原則 false） */
  ok: boolean;
  /** 終了フローでの送信試行回数 */
  pushAttempts: number;
  /** 上書き防止で止まったか */
  blocked: boolean;
  /** 終了時点の未送信の変更件数 */
  changeCount: number;
  /** 終了時点の未対応Inbox残数 */
  inboxRemaining: number;
  /** 終了時点の未見残数 */
  unseenRemaining: number;
  /** 短いメモ（任意） */
  note?: string;
}

/** 巡回ヘルスチェックの保持上限（古い順に落とす） */
export const PATROL_HEALTH_LOG_LIMIT = 20;

/**
 * 付箋メモへの返信1件（v211〜）。
 * 本人が解説の付箋メモで「助けを呼ぶ」を押したメモへ、巡回のMuseが
 * 問題文・解説・引用・疑問を読んで噛み砕いて答えたもの。
 * メモ本体は side_memos.json 側にあり、ここは返信だけを持つ
 * （巡回の書き込み範囲を muse_patrol.json のみに保つため）。
 */
export interface MuseSideMemoReply {
  id: string;
  /** 返信先の付箋メモID */
  memoId: string;
  /** 対象問題ID（受信箱からのジャンプ用） */
  problemId: string;
  /** 書いた時点の問題タイトル（表示の保険） */
  problemTitle?: string;
  createdAt: string;
  /** 噛み砕いた説明（Markdown + LaTeX） */
  body: string;
}

function sanitizeSideMemoReplies(raw: unknown): MuseSideMemoReply[] {
  if (!Array.isArray(raw)) return [];
  const out: MuseSideMemoReply[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = asString(r.id);
    const memoId = asString(r.memoId);
    const problemId = asString(r.problemId);
    const body = asString(r.body);
    if (!id || !memoId || !body || seen.has(id)) continue;
    seen.add(id);
    const problemTitle = asString(r.problemTitle);
    out.push({
      id,
      memoId,
      problemId,
      ...(problemTitle ? { problemTitle } : {}),
      createdAt: asString(r.createdAt),
      body,
    });
  }
  return out.sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0));
}

/** 付箋メモへの返信をメモIDごとに引ける形にする（引き出し表示用） */
export function groupSideMemoRepliesByMemoId(
  doc: MusePatrolDoc | null
): Map<string, MuseSideMemoReply[]> {
  const out = new Map<string, MuseSideMemoReply[]>();
  if (!doc) return out;
  for (const r of doc.sideMemoReplies || []) {
    const arr = out.get(r.memoId) || [];
    arr.push(r);
    out.set(r.memoId, arr);
  }
  return out;
}

/** ノート提案の種類（v197〜。link は v206〜: 本文を変えず関連問題の紐付けだけを変える） */
export type MuseNoteProposalKind = 'add-line' | 'edit' | 'new-note' | 'link';

/** ノート提案の審査状態。アプリ側（本人）だけが変える */
export type MuseNoteProposalStatus = 'pending' | 'applied' | 'rejected';

/**
 * 経験則ノート／マイルールへの「ノート提案」1件（v197〜、プルリクエスト型）。
 * 巡回のMuseと開発側の Muse が、ノートを直接書き換える代わりに
 * この形で提案だけを積み、本人が受信箱で差分と理由を見て取り込むか決める。
 * - reason（理由1行）は必須。無い提案は整形で落とす。
 * - lines は行単位で選べる追加・差し替え行（add-line=追加行、edit=before の置換行）。
 * - new-note は content（本文全文）を持ち、targetTitle が新しいノートのタイトル。
 * - status はアプリ側の審査結果で、巡回が次回に却下済みを再提案しない材料になる。
 *   マージでは statusUpdatedAt が新しい方の status を採用する。
 */
export interface MuseNoteProposal {
  id: string;
  /** 提案者（表示名。例: 「巡回のMuse」） */
  proposer: string;
  createdAt: string;
  /** 対象ノートのID（分かれば）。無ければ targetTitle の完全一致で引く */
  targetNoteId?: string;
  /** 対象ノートのタイトル（new-note では新しいノートのタイトル） */
  targetTitle: string;
  kind: MuseNoteProposalKind;
  /** 追加先の見出し（任意。例: 「やってはいけない」） */
  section?: string;
  /** edit の対象になる現在の本文の一部（そのまま含まれていないと競合扱い） */
  before?: string;
  /** 追加行／置換後の行（行単位で選択できる） */
  lines: string[];
  /** new-note の本文全文 */
  content?: string;
  /** 取り込み時にノートの関連問題へ追加する問題ID（v205〜。具体例は本文に書かず関連問題として紐付ける） */
  addRelatedProblemIds?: string[];
  /** 取り込み時に対象ノートの関連問題から外す問題ID（v206〜。add と重なったら外す方が勝つ） */
  removeRelatedProblemIds?: string[];
  /**
   * 箇条書きグループごとの問題紐付け追加（v321〜）。
   * anchorText はグループ頭の行の原文、problemIds は付ける問題。
   * 行き先グループが本文に見つからない提案は競合扱いで取り込まない。
   */
  addGroupProblemLinks?: GroupProblemLinkChange[];
  /** 箇条書きグループごとの問題紐付け外し（v321〜） */
  removeGroupProblemLinks?: GroupProblemLinkChange[];
  /** なぜ入れるか（1行・必須） */
  reason: string;
  /** 根拠（ミス記録・問題への参照を文字列で。任意） */
  grounds: string[];
  status: MuseNoteProposalStatus;
  /** status が最後に変わった日時 ISO */
  statusUpdatedAt?: string;
  /** 取り込んだ日時 ISO */
  appliedAt?: string;
  /** 実際に取り込んだ行 */
  appliedLines?: string[];
  /** 取り込みで作られた／更新されたノートのID */
  appliedNoteId?: string;
  /** 書き込み許可ノートへの自動反映で取り込まれた時 true（v199〜） */
  appliedAutomatically?: boolean;
}

/**
 * 取り込み済み提案の効果点検用の細い記録（v348〜）。
 * 提案履歴が直近20件で整理されても、「取り込み済みなのに効果がノートに
 * 残っていない」状態を開いた時に点検・自己修復できるよう、効果の要点だけ残す。
 * 紐付け・関連問題はそのまま（小さい）。本文の行は合計2000字までなら原文、
 * それを超える大きな書き換えは行ごとの印（ハッシュ）だけ残す
 * （欠けは検出できるが、大きな本文の自動復元はしない）。
 * 保持は直近200件。1件あたり紐付け中心で数百バイト程度。
 */
export interface AppliedProposalCheck {
  id: string;
  targetNoteId?: string;
  targetTitle: string;
  kind: MuseNoteProposalKind;
  appliedAt: string;
  proposer?: string;
  reason?: string;
  section?: string;
  /** edit の置換前（小さい時だけ原文） */
  before?: string;
  beforeHash?: string;
  /** 取り込んだ行（小さい時だけ原文） */
  appliedLines?: string[];
  appliedLineHashes?: string[];
  addRelatedProblemIds?: string[];
  removeRelatedProblemIds?: string[];
  addGroupProblemLinks?: GroupProblemLinkChange[];
  removeGroupProblemLinks?: GroupProblemLinkChange[];
  /** 対応したコメントID（grounds の noteComment: から） */
  commentIds?: string[];
}

export const APPLIED_PROPOSAL_CHECK_LIMIT = 200;
const APPLIED_CHECK_TEXT_LIMIT = 2000;

/** 行の印（FNV-1a 32bit の16進）。本文を残さず欠けだけ検出するため */
export function proposalLineHash(line: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < line.length; i++) {
    h ^= line.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 取り込み済み提案から効果点検用の細い記録を作る（v348〜） */
export function appliedProposalCheckFromProposal(
  p: MuseNoteProposal
): AppliedProposalCheck | null {
  if (p.status !== 'applied') return null;
  const appliedAt = p.appliedAt || p.statusUpdatedAt || '';
  if (!appliedAt) return null;
  const lines = (p.appliedLines && p.appliedLines.length > 0 ? p.appliedLines : p.lines) || [];
  const textSize = (p.before || '').length + lines.join('\n').length;
  const keepText = textSize <= APPLIED_CHECK_TEXT_LIMIT;
  const commentIds: string[] = [];
  for (const g of p.grounds || []) {
    const m = /^noteComment:(.+)$/.exec((g || '').trim());
    if (m && m[1].trim() && !commentIds.includes(m[1].trim())) commentIds.push(m[1].trim());
  }
  return {
    id: p.id,
    ...((p.appliedNoteId || p.targetNoteId)
      ? { targetNoteId: p.appliedNoteId || p.targetNoteId }
      : {}),
    targetTitle: p.targetTitle,
    kind: p.kind,
    appliedAt,
    ...(p.proposer ? { proposer: p.proposer } : {}),
    ...(p.reason ? { reason: p.reason.slice(0, 500) } : {}),
    ...(p.section ? { section: p.section } : {}),
    ...(p.before && keepText ? { before: p.before } : {}),
    ...(p.before ? { beforeHash: proposalLineHash(p.before) } : {}),
    ...(lines.length > 0 && keepText ? { appliedLines: lines } : {}),
    ...(lines.length > 0
      ? { appliedLineHashes: lines.filter((l) => l.trim()).map(proposalLineHash) }
      : {}),
    ...(p.addRelatedProblemIds?.length ? { addRelatedProblemIds: p.addRelatedProblemIds } : {}),
    ...(p.removeRelatedProblemIds?.length
      ? { removeRelatedProblemIds: p.removeRelatedProblemIds }
      : {}),
    ...(p.addGroupProblemLinks?.length ? { addGroupProblemLinks: p.addGroupProblemLinks } : {}),
    ...(p.removeGroupProblemLinks?.length
      ? { removeGroupProblemLinks: p.removeGroupProblemLinks }
      : {}),
    ...(commentIds.length > 0 ? { commentIds } : {}),
  };
}

/** 点検記録をIDの和集合でまとめ、直近200件に絞る（v348〜） */
export function mergeAppliedProposalChecks(
  lists: AppliedProposalCheck[][]
): AppliedProposalCheck[] {
  const byId = new Map<string, AppliedProposalCheck>();
  for (const list of lists) {
    for (const c of list || []) {
      const prev = byId.get(c.id);
      if (!prev || (c.appliedAt || '') >= (prev.appliedAt || '')) byId.set(c.id, c);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => (a.appliedAt < b.appliedAt ? -1 : a.appliedAt > b.appliedAt ? 1 : 0))
    .slice(-APPLIED_PROPOSAL_CHECK_LIMIT);
}

/**
 * 復習リスト提案1件（v222〜）。
 * Muse側（巡回のMuse・開発側の Muse）が、本人の復習リスト
 * （own_review）へ問題を足すための提案。アプリは巡回データの
 * 自動取り込みのタイミングで、実在する問題の提案を復習リストへ
 * 自動追加する（理由はそのままリストのタイトルになる）。
 * - id は提案ごとに一意。復習アイテムのIDはこの id から決定的に
 *   作るので、再処理しても重複せず、本人が外したら墓標で戻らない。
 * - reason は必須・最大200字。無い提案は整形で落とす。
 */
export interface MuseReviewProposal {
  id: string;
  /** 復習リストへ入れる問題のID */
  problemId: string;
  /** なぜ入れるか（復習リストのタイトルになる。最大200字） */
  reason: string;
  createdAt: string;
}

/**
 * 解説の取り込み箱の審査状態（v238〜）。
 * - pending: 届いた直後でアプリ未処理（書き手はこれで書く）
 * - applied: 君の問題ぜんぶへ取り込み済み
 * - duplicate: 同じ問題文の問題が既にあるため確認待ち（本人が取り込む／やめるを決める）
 * - error: 形式が合わず取り込めない（理由を errorReason に残して箱に残す）
 * - rejected: 本人が取り込まないと決めた
 * status はアプリ側だけが pending から先へ進める。
 */
export type MuseExplanationInboxStatus =
  | 'pending'
  | 'applied'
  | 'duplicate'
  | 'error'
  | 'rejected';

/**
 * 解説の取り込み箱1件（v238〜）。
 * 解説担当のMuseが Google AI Studio で生成した6章解説（統合Markdown）を
 * そのまま markdown に入れて積む。本人が貼り付けなくても、アプリが
 * 起動・復帰の自動取り込みで君の問題ぜんぶへ追加する。
 * - markdown は必須。無いものは整形で落とす。
 * - title / source / tags / folder は任意の補助情報。markdown 先頭の
 *   フロントマター（problem/source/folder/tags）があればそちらが優先される
 *   （既存のMarkdown一括取り込みと同じ流儀）。
 * - 取り込み結果は status ほかで書き戻すので、書き手は後から確認できる。
 */
export interface MuseExplanationInboxItem {
  id: string;
  /** 書き手（表示名。例: 「解説担当のMuse」） */
  proposer: string;
  createdAt: string;
  /** 問題名（任意。フロントマターの problem が優先） */
  title?: string;
  /** 出典（任意。既存の出典名と完全一致した時だけ付く） */
  source?: string;
  /** 分野タグ（任意。既存タグと完全一致したものだけ付く。最大3件） */
  tags?: string[];
  /** 保存先フォルダ名（任意。既存フォルダ名と完全一致した時だけ付く） */
  folder?: string;
  /** AI Studio 生成の6章解説Markdown全文（フロントマター付き可） */
  markdown: string;
  status: MuseExplanationInboxStatus;
  /** status が最後に変わった日時 ISO */
  statusUpdatedAt?: string;
  /** 取り込んだ日時 ISO */
  appliedAt?: string;
  /** 取り込みで作られた問題のID */
  appliedProblemId?: string;
  /** duplicate の時、重なった既存問題のID */
  duplicateProblemId?: string;
  /** duplicate の時、重なった既存問題のタイトル（表示用） */
  duplicateTitle?: string;
  /** error の時、取り込めなかった理由 */
  errorReason?: string;
}

export interface MusePatrolDoc {
  /** 版ID。変更のたびに新しい値になる（同期シグネチャの照合にも使う） */
  versionId: string;
  /** このドキュメントが最後に変更された日時 ISO */
  updatedAt: string;
  /** 日記エントリ（createdAt 昇順） */
  entries: MusePatrolEntry[];
  /** パターン一覧の本文（Markdown） */
  patternsText: string;
  /** パターン一覧が最後に書き換えられた日時 ISO */
  patternsUpdatedAt: string;
  /** 記録への短評 */
  recordComments: MusePatrolRecordComment[];
  /** ミス記録への書き込み（問題ごと） */
  problemNotes: MusePatrolProblemNote[];
  /** 削除した問題書き込みIDの墓標 */
  deletedProblemNoteIds: string[];
  /** Museとのトークの発言（全体の話・相談用、createdAt 昇順） */
  talkMessages: MusePatrolTalkMessage[];
  /** 削除したトーク発言IDの墓標 */
  deletedTalkMessageIds: string[];
  /** 削除したエントリIDの墓標（和集合マージで復活させないため） */
  deletedEntryIds: string[];
  /** 削除した短評IDの墓標 */
  deletedCommentIds: string[];
  /** エントリ・短評への返信 */
  replies: MusePatrolReply[];
  /** 削除した返信IDの墓標 */
  deletedReplyIds: string[];
  /** どこまで見たか: 見た中で一番新しい保管庫記録の createdAt。未巡回は null */
  lastSeenRecordAt: string | null;
  /** 最後に巡回した日時 ISO */
  lastPatrolAt: string | null;
  /** 次のおすすめ（巡回ごとに丸ごと入れ替える。最大5件） */
  recommendations: MusePatrolRecommendation[];
  /** おすすめが最後に差し替えられた日時 ISO（マージ判定用） */
  recommendationsUpdatedAt: string;
  /** 復習トピックのおすすめ（巡回ごとに丸ごと入れ替える。最大3件） */
  topicRecommendations: MusePatrolTopicRecommendation[];
  /** 復習トピックが最後に差し替えられた日時 ISO（マージ判定用） */
  topicRecommendationsUpdatedAt: string;
  /** 過去の復習トピックの履歴（v198〜。アプリが差し替え時に退避する。旧データでは未設定→空配列として読む） */
  topicHistory: MusePatrolTopicHistoryEntry[];
  /** 巡回手順書の内蔵版の本文（Markdown）。巡回は毎回これを正として読む */
  instructionsText: string;
  /** 手順書の版番号（差し替えるたびに +1。未取り込みは 0） */
  instructionsVersion: number;
  /** 手順書が最後に差し替えられた日時 ISO（マージ判定用） */
  instructionsUpdatedAt: string;
  /** Issue下書き（v127〜。旧データでは未設定→空配列として読む） */
  issueDrafts: MusePatrolIssueDraft[];
  /** 削除したIssue下書きIDの墓標 */
  deletedIssueDraftIds: string[];
  /** 巡回ヘルスチェック（異常のみ・最新20件。v127〜） */
  patrolHealthLogs: MusePatrolHealthLog[];
  /** ノート提案（v197〜。旧データでは未設定→空配列として読む） */
  noteProposals: MuseNoteProposal[];
  /**
   * 履歴整理で落とした提案IDの墓標（v274〜）。適用済み・却下済みは直近
   * NOTE_PROPOSAL_HISTORY_LIMIT 件だけ残し、落とした分はここにIDだけ残す。
   * 巡回や旧端末が古い履歴を再送してきても合体で復活しないための決まり。
   * 旧データでは未設定→空配列として読む。旧版端末は知らない項目として
   * そのまま持ち越すので互換は保たれる。
   */
  prunedNoteProposalIds: string[];
  /** 取り込み済み提案の効果点検記録（v348〜。履歴整理後も自己修復できるよう細く残す） */
  appliedProposalChecks: AppliedProposalCheck[];
  /** 君宛て受信箱の種類ごとの既読時刻（v208〜。同期され端末間で共有） */
  inboxSeenAt: MuseInboxSeenAt;
  /**
   * ホームの「Museからの新着」カードを既読にした時刻（v287〜。同期され端末間で共有）。
   * 提案の審査待ち等は受信箱では常時未読扱いのため、カード自体の既読は別に持つ。
   * これより新しい新着が来たらカードが再び出る。未設定は ''。
   */
  homeNewArrivalSeenAt: string;
  /** 付箋メモへの返信（v211〜。巡回がメモID付きで書く。旧データでは未設定→空配列） */
  sideMemoReplies: MuseSideMemoReply[];
  /** 復習リスト提案（v222〜。旧データでは未設定→空配列として読む） */
  reviewProposals: MuseReviewProposal[];
  /** 解説の取り込み箱（v238〜。旧データでは未設定→空配列として読む） */
  explanationInbox: MuseExplanationInboxItem[];
}

export const MUSE_PATROL_STORAGE_KEY = 'science_muse_patrol';

let idSeq = 0;

/** エントリ・短評・版のIDを作る（端末・時刻・乱数・連番で一意化） */
export function createMusePatrolId(prefix: string, at: string = new Date().toISOString()): string {
  idSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.parse(at).toString(36)}_${rand}_${idSeq.toString(36)}`;
}

export function createEmptyMusePatrolDoc(at: string = new Date().toISOString()): MusePatrolDoc {
  return {
    versionId: createMusePatrolId('mpv', at),
    updatedAt: at,
    entries: [],
    patternsText: '',
    patternsUpdatedAt: '',
    recordComments: [],
    problemNotes: [],
    deletedProblemNoteIds: [],
    talkMessages: [],
    deletedTalkMessageIds: [],
    deletedEntryIds: [],
    deletedCommentIds: [],
    replies: [],
    deletedReplyIds: [],
    lastSeenRecordAt: null,
    lastPatrolAt: null,
    recommendations: [],
    recommendationsUpdatedAt: '',
    topicRecommendations: [],
    topicRecommendationsUpdatedAt: '',
    topicHistory: [],
    instructionsText: SCIENCE_PATROL_INSTRUCTIONS_TEXT,
    instructionsVersion: SCIENCE_PATROL_INSTRUCTIONS_VERSION,
    instructionsUpdatedAt: SCIENCE_PATROL_INSTRUCTIONS_SEED_AT,
    issueDrafts: [],
    deletedIssueDraftIds: [],
    patrolHealthLogs: [],
    noteProposals: [],
    prunedNoteProposalIds: [],
    appliedProposalChecks: [],
    inboxSeenAt: {},
    homeNewArrivalSeenAt: '',
    sideMemoReplies: [],
    reviewProposals: [],
    explanationInbox: [],
  };
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asVersion(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function sanitizeAuthor(v: unknown): MusePatrolAuthor {
  return v === 'user' ? 'user' : 'muse';
}

function sanitizeReplies(raw: unknown): MusePatrolReply[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolReply[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = asString(r.id);
    const targetId = asString(r.targetId);
    const body = asString(r.body);
    if (!id || !targetId || seen.has(id) || !body) continue;
    seen.add(id);
    out.push({
      id,
      targetType: r.targetType === 'comment' ? 'comment' : r.targetType === 'problemNote' ? 'problemNote' : 'entry',
      targetId,
      author: sanitizeAuthor(r.author),
      createdAt: asString(r.createdAt),
      body,
      // 引用返信の引用文（v123）。整形で落とすと引用が同期の往復で消える（v128で修正）
      ...(asString(r.quote) ? { quote: asString(r.quote) } : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

function sanitizeEntries(raw: unknown): MusePatrolEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const id = asString(e.id);
    const body = asString(e.body);
    if (!id || seen.has(id) || !body) continue;
    seen.add(id);
    out.push({ id, createdAt: asString(e.createdAt), body, author: sanitizeAuthor(e.author) });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

function sanitizeComments(raw: unknown): MusePatrolRecordComment[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolRecordComment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const id = asString(c.id);
    const recordId = asString(c.recordId);
    const body = asString(c.body);
    if (!id || !recordId || seen.has(id) || !body) continue;
    seen.add(id);
    const problemId = asString(c.problemId);
    const related: MusePatrolCommentRelated[] = [];
    if (Array.isArray(c.related)) {
      const seenRelated = new Set<string>();
      for (const rel of c.related) {
        if (!rel || typeof rel !== 'object') continue;
        const rr = rel as Record<string, unknown>;
        const relRecordId = asString(rr.recordId);
        if (!relRecordId) continue;
        const relProblemId = asString(rr.problemId);
        const key = `${relRecordId}::${relProblemId}`;
        if (seenRelated.has(key)) continue;
        seenRelated.add(key);
        related.push({
          recordId: relRecordId,
          ...(relProblemId
            ? { problemId: relProblemId, problemTitle: asString(rr.problemTitle) }
            : {}),
          ...(asString(rr.note) ? { note: asString(rr.note) } : {}),
        });
        if (related.length >= 5) break;
      }
    }
    out.push({
      id,
      recordId,
      createdAt: asString(c.createdAt),
      body,
      author: sanitizeAuthor(c.author),
      ...(problemId ? { problemId, problemTitle: asString(c.problemTitle) } : {}),
      ...(related.length > 0 ? { related } : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

function sanitizeProblemNotes(raw: unknown): MusePatrolProblemNote[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolProblemNote[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const n = item as Record<string, unknown>;
    const id = asString(n.id);
    const problemId = asString(n.problemId);
    const body = asString(n.body);
    if (!id || !problemId || seen.has(id) || !body) continue;
    seen.add(id);
    out.push({
      id,
      problemId,
      ...(asString(n.problemTitle) ? { problemTitle: asString(n.problemTitle) } : {}),
      createdAt: asString(n.createdAt),
      body,
      author: sanitizeAuthor(n.author),
      ...(asString(n.explanationSectionTitle)
        ? { explanationSectionTitle: asString(n.explanationSectionTitle) }
        : {}),
      ...(asString(n.explanationQuote)
        ? { explanationQuote: asString(n.explanationQuote) }
        : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

function sanitizeTalkMessages(raw: unknown): MusePatrolTalkMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolTalkMessage[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const id = asString(m.id);
    const body = asString(m.body);
    if (!id || seen.has(id) || !body) continue;
    seen.add(id);
    out.push({
      id,
      createdAt: asString(m.createdAt),
      body,
      author: sanitizeAuthor(m.author),
      ...(asString(m.problemId)
        ? { problemId: asString(m.problemId), problemTitle: asString(m.problemTitle) }
        : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

function sanitizeRecommendations(raw: unknown): MusePatrolRecommendation[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolRecommendation[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const problemId = asString(r.problemId);
    if (!problemId || seen.has(problemId)) continue;
    seen.add(problemId);
    const related: MusePatrolRecommendationRelated[] = [];
    if (Array.isArray(r.related)) {
      const seenRelated = new Set<string>();
      for (const rel of r.related) {
        if (!rel || typeof rel !== 'object') continue;
        const rr = rel as Record<string, unknown>;
        const relId = asString(rr.problemId);
        if (!relId || seenRelated.has(relId)) continue;
        seenRelated.add(relId);
        related.push({
          problemId: relId,
          problemTitle: asString(rr.problemTitle),
          note: asString(rr.note),
        });
        if (related.length >= 5) break;
      }
    }
    const displayTitle = asString(r.displayTitle).trim();
    out.push({
      problemId,
      problemTitle: asString(r.problemTitle),
      ...(displayTitle ? { displayTitle } : {}),
      reason: asString(r.reason),
      kind: r.kind === 'similar' ? 'similar' : 'weakness',
      ...(related.length > 0 ? { related } : {}),
      createdAt: asString(r.createdAt),
    });
    if (out.length >= 5) break;
  }
  return out;
}

function sanitizeTopicRecommendations(raw: unknown): MusePatrolTopicRecommendation[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolTopicRecommendation[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const name = asString(r.name).trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const problems: MusePatrolTopicProblem[] = [];
    if (Array.isArray(r.problems)) {
      const seenProblems = new Set<string>();
      for (const p of r.problems) {
        if (!p || typeof p !== 'object') continue;
        const pp = p as Record<string, unknown>;
        const pid = asString(pp.problemId);
        if (!pid || seenProblems.has(pid)) continue;
        seenProblems.add(pid);
        problems.push({ problemId: pid, problemTitle: asString(pp.problemTitle) });
        if (problems.length >= 3) break;
      }
    }
    out.push({
      name,
      reason: asString(r.reason),
      ...(problems.length > 0 ? { problems } : {}),
      createdAt: asString(r.createdAt),
    });
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * 復習トピック履歴の整形（v198〜）。
 * キー（topicsUpdatedAt）ごとに1件へ寄せ、重複時は archivedAt が早い方を残す。
 * トピックが空のセットは履歴に残さない。並びは topicsUpdatedAt 昇順。
 */
function sanitizeTopicHistory(raw: unknown): MusePatrolTopicHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, MusePatrolTopicHistoryEntry>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const h = item as Record<string, unknown>;
    const topicsUpdatedAt = asString(h.topicsUpdatedAt);
    if (!topicsUpdatedAt) continue;
    const topics = sanitizeTopicRecommendations(h.topics);
    if (topics.length === 0) continue;
    const archivedAt = asString(h.archivedAt);
    const prev = byKey.get(topicsUpdatedAt);
    if (!prev || (archivedAt && (!prev.archivedAt || archivedAt < prev.archivedAt))) {
      byKey.set(topicsUpdatedAt, { topicsUpdatedAt, archivedAt, topics });
    }
  }
  return Array.from(byKey.values()).sort((x, y) =>
    x.topicsUpdatedAt < y.topicsUpdatedAt ? -1 : x.topicsUpdatedAt > y.topicsUpdatedAt ? 1 : 0
  );
}

function sanitizeIssueDrafts(raw: unknown): MusePatrolIssueDraft[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolIssueDraft[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const id = asString(d.id);
    const title = asString(d.title);
    if (!id || seen.has(id) || !title) continue;
    seen.add(id);
    out.push({
      id,
      createdAt: asString(d.createdAt),
      author: sanitizeAuthor(d.author),
      title,
      scene: asString(d.scene),
      repro: asString(d.repro),
      expected: asString(d.expected),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

function sanitizeHealthLogs(raw: unknown): MusePatrolHealthLog[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolHealthLog[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const h = item as Record<string, unknown>;
    const id = asString(h.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const num = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    out.push({
      id,
      createdAt: asString(h.createdAt),
      endedAt: asString(h.endedAt),
      ok: h.ok === true,
      pushAttempts: num(h.pushAttempts),
      blocked: h.blocked === true,
      changeCount: num(h.changeCount),
      inboxRemaining: num(h.inboxRemaining),
      unseenRemaining: num(h.unseenRemaining),
      ...(asString(h.note) ? { note: asString(h.note) } : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  // 保持は最新20件まで（古い順に落とす）
  return out.slice(-PATROL_HEALTH_LOG_LIMIT);
}

function sanitizeAppliedProposalChecks(raw: unknown): AppliedProposalCheck[] {
  if (!Array.isArray(raw)) return [];
  const out: AppliedProposalCheck[] = [];
  const seen = new Set<string>();
  const cleanIds = (v: unknown): string[] =>
    Array.isArray(v)
      ? Array.from(new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0)))
      : [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const id = asString(c.id);
    const appliedAt = asString(c.appliedAt);
    if (!id || seen.has(id) || !appliedAt) continue;
    seen.add(id);
    const kind: MuseNoteProposalKind =
      c.kind === 'edit' ? 'edit' : c.kind === 'new-note' ? 'new-note' : c.kind === 'link' ? 'link' : 'add-line';
    const addRelatedProblemIds = cleanIds(c.addRelatedProblemIds);
    const removeRelatedProblemIds = cleanIds(c.removeRelatedProblemIds);
    const addGroupProblemLinks = sanitizeGroupProblemLinkChanges(c.addGroupProblemLinks);
    const removeGroupProblemLinks = sanitizeGroupProblemLinkChanges(c.removeGroupProblemLinks);
    const commentIds = cleanIds(c.commentIds);
    out.push({
      id,
      ...(asString(c.targetNoteId) ? { targetNoteId: asString(c.targetNoteId) } : {}),
      targetTitle: asString(c.targetTitle),
      kind,
      appliedAt,
      ...(asString(c.proposer) ? { proposer: asString(c.proposer).slice(0, 60) } : {}),
      ...(asString(c.reason) ? { reason: asString(c.reason).slice(0, 500) } : {}),
      ...(asString(c.section) ? { section: asString(c.section) } : {}),
      ...(asString(c.before) ? { before: asString(c.before) } : {}),
      ...(asString(c.beforeHash) ? { beforeHash: asString(c.beforeHash) } : {}),
      ...(Array.isArray(c.appliedLines)
        ? { appliedLines: c.appliedLines.filter((l): l is string => typeof l === 'string') }
        : {}),
      ...(Array.isArray(c.appliedLineHashes)
        ? { appliedLineHashes: c.appliedLineHashes.filter((l): l is string => typeof l === 'string') }
        : {}),
      ...(addRelatedProblemIds.length ? { addRelatedProblemIds } : {}),
      ...(removeRelatedProblemIds.length ? { removeRelatedProblemIds } : {}),
      ...(addGroupProblemLinks.length ? { addGroupProblemLinks } : {}),
      ...(removeGroupProblemLinks.length ? { removeGroupProblemLinks } : {}),
      ...(commentIds.length ? { commentIds } : {}),
    });
  }
  return mergeAppliedProposalChecks([out]);
}

export function sanitizeNoteProposals(raw: unknown): MuseNoteProposal[] {
  if (!Array.isArray(raw)) return [];
  const out: MuseNoteProposal[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const id = asString(p.id);
    // 理由（reason）は必須。無い提案は受け付けない
    const reason = asString(p.reason).trim();
    if (!id || seen.has(id) || !reason) continue;
    const kind: MuseNoteProposalKind =
      p.kind === 'edit'
        ? 'edit'
        : p.kind === 'new-note'
          ? 'new-note'
          : p.kind === 'link'
            ? 'link'
            : 'add-line';
    const lines = Array.isArray(p.lines)
      ? p.lines.filter((l): l is string => typeof l === 'string')
      : [];
    const content = asString(p.content);
    const targetTitle = asString(p.targetTitle);
    const cleanIds = (raw: unknown): string[] =>
      Array.isArray(raw)
        ? Array.from(
            new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0))
          )
        : [];
    const addRelatedProblemIds = cleanIds(p.addRelatedProblemIds);
    const removeRelatedProblemIds = cleanIds(p.removeRelatedProblemIds);
    const addGroupProblemLinks = sanitizeGroupProblemLinkChanges(p.addGroupProblemLinks);
    const removeGroupProblemLinks = sanitizeGroupProblemLinkChanges(p.removeGroupProblemLinks);
    if (kind === 'new-note') {
      if (!targetTitle || (!content && lines.length === 0)) continue;
    } else if (kind === 'link') {
      // 紐付けだけの提案（v206〜）: 行は無くてよいが、追加か削除のどちらかは必須
      if (
        addRelatedProblemIds.length === 0 &&
        removeRelatedProblemIds.length === 0 &&
        addGroupProblemLinks.length === 0 &&
        removeGroupProblemLinks.length === 0
      )
        continue;
    } else if (lines.length === 0) {
      continue;
    }
    if (kind === 'edit' && !asString(p.before)) continue;
    seen.add(id);
    const status: MuseNoteProposalStatus =
      p.status === 'applied' ? 'applied' : p.status === 'rejected' ? 'rejected' : 'pending';
    out.push({
      id,
      proposer: asString(p.proposer) || '巡回のMuse',
      createdAt: asString(p.createdAt),
      ...(asString(p.targetNoteId) ? { targetNoteId: asString(p.targetNoteId) } : {}),
      targetTitle,
      kind,
      ...(asString(p.section) ? { section: asString(p.section) } : {}),
      ...(asString(p.before) ? { before: asString(p.before) } : {}),
      lines,
      ...(content ? { content } : {}),
      ...(addRelatedProblemIds.length > 0 ? { addRelatedProblemIds } : {}),
      ...(removeRelatedProblemIds.length > 0 ? { removeRelatedProblemIds } : {}),
      ...(addGroupProblemLinks.length > 0 ? { addGroupProblemLinks } : {}),
      ...(removeGroupProblemLinks.length > 0 ? { removeGroupProblemLinks } : {}),
      reason,
      grounds: Array.isArray(p.grounds)
        ? p.grounds.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        : [],
      status,
      ...(asString(p.statusUpdatedAt) ? { statusUpdatedAt: asString(p.statusUpdatedAt) } : {}),
      ...(asString(p.appliedAt) ? { appliedAt: asString(p.appliedAt) } : {}),
      ...(Array.isArray(p.appliedLines)
        ? { appliedLines: p.appliedLines.filter((l): l is string => typeof l === 'string') }
        : {}),
      ...(asString(p.appliedNoteId) ? { appliedNoteId: asString(p.appliedNoteId) } : {}),
      ...(p.appliedAutomatically === true ? { appliedAutomatically: true } : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

/** 同じ提案IDの2件から、審査状態（status まわり）として新しい方を残す */
function pickNoteProposalWinner(
  a: MuseNoteProposal,
  b: MuseNoteProposal
): MuseNoteProposal {
  const aResolved = a.status !== 'pending';
  const bResolved = b.status !== 'pending';
  if (aResolved !== bResolved) return aResolved ? a : b;
  const aAt = a.statusUpdatedAt || a.appliedAt || '';
  const bAt = b.statusUpdatedAt || b.appliedAt || '';
  return bAt > aAt ? b : a;
}

/** 適用済み・却下済みの提案履歴として残す直近の件数（v274） */
export const NOTE_PROPOSAL_HISTORY_LIMIT = 20;

function noteProposalResolvedAt(p: MuseNoteProposal): string {
  return p.statusUpdatedAt || p.appliedAt || p.createdAt || '';
}

/**
 * 提案履歴の整理（v274）。巡回ファイルは提案履歴の積み重ねで約1.95MBまで
 * 膨らみ、トーク返信1回でも丸ごと送り直しになっていたため、審査が済んだ
 * 提案（applied / rejected）は直近 NOTE_PROPOSAL_HISTORY_LIMIT 件だけ残す。
 * pending は全部残す。落とした提案のIDは墓標（prunedNoteProposalIds）に
 * 残し、巡回や旧端末が古い履歴を再送してきても復活しないようにする。
 * 読み込み（sanitize）と合体（merge）の両方で通すので、既存の151件も
 * 次回取り込み／保存で自動的に整理される。
 */
export function pruneNoteProposalHistory(
  proposals: MuseNoteProposal[],
  prunedIds: string[],
  existingChecks: AppliedProposalCheck[] = []
): {
  noteProposals: MuseNoteProposal[];
  prunedNoteProposalIds: string[];
  appliedProposalChecks: AppliedProposalCheck[];
} {
  const prunedSet = new Set(prunedIds);
  const alive = proposals.filter((p) => !prunedSet.has(p.id));
  const resolved = alive
    .filter((p) => p.status !== 'pending')
    .sort((a, b) =>
      noteProposalResolvedAt(a) < noteProposalResolvedAt(b)
        ? -1
        : noteProposalResolvedAt(a) > noteProposalResolvedAt(b)
          ? 1
          : 0
    );
  const excess = resolved.slice(
    0,
    Math.max(0, resolved.length - NOTE_PROPOSAL_HISTORY_LIMIT)
  );
  // 取り込み済みは履歴に残る分も含め点検記録を作る（整理で消えても点検できる。v348〜）
  const derived = alive
    .map(appliedProposalCheckFromProposal)
    .filter((c): c is AppliedProposalCheck => !!c);
  const appliedProposalChecks = mergeAppliedProposalChecks([existingChecks, derived]);
  if (excess.length === 0) {
    return {
      noteProposals: alive,
      prunedNoteProposalIds: Array.from(prunedSet),
      appliedProposalChecks,
    };
  }
  const excessIds = new Set(excess.map((p) => p.id));
  for (const id of excessIds) prunedSet.add(id);
  return {
    noteProposals: alive.filter((p) => !excessIds.has(p.id)),
    prunedNoteProposalIds: Array.from(prunedSet),
    appliedProposalChecks,
  };
}

function sanitizeReviewProposals(raw: unknown): MuseReviewProposal[] {
  if (!Array.isArray(raw)) return [];
  const out: MuseReviewProposal[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = asString(r.id).trim();
    const problemId = asString(r.problemId).trim();
    const reason = asString(r.reason).trim().slice(0, 200);
    if (!id || !problemId || !reason || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, problemId, reason, createdAt: asString(r.createdAt) });
  }
  // 提案の並び順（入れる順）を保つため createdAt 昇順・同刻は元の順
  return out.sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0));
}

function sanitizeExplanationInbox(raw: unknown): MuseExplanationInboxItem[] {
  if (!Array.isArray(raw)) return [];
  const out: MuseExplanationInboxItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = asString(r.id).trim();
    const rawMarkdown = asString(r.markdown);
    const rawStatus = asString(r.status);
    // v277: 取り込み済み・却下済みは本文を落として状態だけ残す（増殖停止）。
    // 本文は問題側に入っているので二重持ちになるため。
    const stubbed = rawStatus === 'applied' || rawStatus === 'rejected';
    const markdown = stubbed ? '' : rawMarkdown;
    if (!id || (!stubbed && !markdown.trim()) || seen.has(id)) continue;
    seen.add(id);
    const status: MuseExplanationInboxStatus =
      r.status === 'applied'
        ? 'applied'
        : r.status === 'duplicate'
          ? 'duplicate'
          : r.status === 'error'
            ? 'error'
            : r.status === 'rejected'
              ? 'rejected'
              : 'pending';
    const tags = Array.isArray(r.tags)
      ? Array.from(
          new Set(r.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0))
        ).slice(0, 3)
      : [];
    out.push({
      id,
      proposer: asString(r.proposer) || '解説担当のMuse',
      createdAt: asString(r.createdAt),
      ...(asString(r.title).trim() ? { title: asString(r.title).trim() } : {}),
      ...(asString(r.source).trim() ? { source: asString(r.source).trim() } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(asString(r.folder).trim() ? { folder: asString(r.folder).trim() } : {}),
      markdown,
      status,
      ...(asString(r.statusUpdatedAt) ? { statusUpdatedAt: asString(r.statusUpdatedAt) } : {}),
      ...(asString(r.appliedAt) ? { appliedAt: asString(r.appliedAt) } : {}),
      ...(asString(r.appliedProblemId) ? { appliedProblemId: asString(r.appliedProblemId) } : {}),
      ...(asString(r.duplicateProblemId)
        ? { duplicateProblemId: asString(r.duplicateProblemId) }
        : {}),
      ...(asString(r.duplicateTitle) ? { duplicateTitle: asString(r.duplicateTitle) } : {}),
      ...(asString(r.errorReason) ? { errorReason: asString(r.errorReason) } : {}),
    });
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return out;
}

/**
 * 同じ取り込み箱IDの2件から残す方を選ぶ。
 * 審査が進んだ状態（applied/rejected）が確認待ち（duplicate/error）より強く、
 * 確認待ちは未処理（pending）より強い。同格なら statusUpdatedAt が新しい方。
 * 書き手が pending の写しを再送しても、取り込み済みが巻き戻らないための決まり。
 */
function pickExplanationInboxWinner(
  a: MuseExplanationInboxItem,
  b: MuseExplanationInboxItem
): MuseExplanationInboxItem {
  const rank = (x: MuseExplanationInboxItem): number =>
    x.status === 'applied' || x.status === 'rejected'
      ? 2
      : x.status === 'duplicate' || x.status === 'error'
        ? 1
        : 0;
  if (rank(a) !== rank(b)) return rank(a) > rank(b) ? a : b;
  const aAt = a.statusUpdatedAt || a.appliedAt || '';
  const bAt = b.statusUpdatedAt || b.appliedAt || '';
  return bAt > aAt ? b : a;
}

function sanitizeInboxSeenAt(raw: unknown): MuseInboxSeenAt {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const d = raw as Record<string, unknown>;
  const out: MuseInboxSeenAt = {};
  for (const kind of ['comments', 'entries', 'talk', 'proposals', 'recommendations', 'sideMemo', 'explanations'] as const) {
    const v = asString(d[kind]);
    if (v) out[kind] = v;
  }
  return out;
}

function sanitizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (typeof v === 'string' && v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/**
 * この版が知っているトップレベル項目の一覧。
 * ここに無い項目は「将来の版が足した項目」として、整形・マージ・保存の
 * どこでも落とさずそのまま持ち越す（v128。2026-11-27 に古い版の送信で
 * instructionsText が消えた事故の恒常対策）。
 */
const MUSE_PATROL_KNOWN_KEYS = new Set([
  'versionId',
  'updatedAt',
  'entries',
  'patternsText',
  'patternsUpdatedAt',
  'recordComments',
  'problemNotes',
  'deletedProblemNoteIds',
  'talkMessages',
  'deletedTalkMessageIds',
  'deletedEntryIds',
  'deletedCommentIds',
  'replies',
  'deletedReplyIds',
  'lastSeenRecordAt',
  'lastPatrolAt',
  'recommendations',
  'recommendationsUpdatedAt',
  'topicRecommendations',
  'topicRecommendationsUpdatedAt',
  'topicHistory',
  'instructionsText',
  'instructionsVersion',
  'instructionsUpdatedAt',
  'issueDrafts',
  'deletedIssueDraftIds',
  'patrolHealthLogs',
  'noteProposals',
  'prunedNoteProposalIds',
  'appliedProposalChecks',
  'inboxSeenAt',
  'homeNewArrivalSeenAt',
  'sideMemoReplies',
  'reviewProposals',
  'explanationInbox',
]);

/** 知らないトップレベル項目だけを取り出す */
function extractUnknownPatrolFields(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!MUSE_PATROL_KNOWN_KEYS.has(k)) out[k] = v;
  }
  return out;
}

/** キー順を正規化した JSON 文字列（中身の同一判定用） */
function canonicalPatrolJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalPatrolJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const parts = Object.keys(rec)
      .sort()
      .filter((k) => rec[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalPatrolJson(rec[k])}`);
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** 版印（versionId / updatedAt）を除いた中身の印 */
function musePatrolContentKey(doc: MusePatrolDoc): string {
  const { versionId: _v, updatedAt: _u, ...rest } = doc as unknown as Record<string, unknown>;
  return canonicalPatrolJson(rest);
}

/**
 * 2つの巡回ドキュメントが「中身まで完全に同じ」かどうか。
 * 受信の取り込み判定はこれを使う（v128）。旧判定は版印と一部の件数だけを
 * 見ていたため、返信だけが増えた差分を「変更なし」と誤判定して捨てていた。
 */
export function musePatrolDocsEqual(
  a: MusePatrolDoc | null,
  b: MusePatrolDoc | null
): boolean {
  if (!a || !b) return a === b;
  return canonicalPatrolJson(a) === canonicalPatrolJson(b);
}

/** 外から来たデータを安全な形に整える。ドキュメントとして読めなければ null */
export function sanitizeMusePatrolDoc(raw: unknown): MusePatrolDoc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  const deletedEntryIds = sanitizeIdList(d.deletedEntryIds);
  const deletedCommentIds = sanitizeIdList(d.deletedCommentIds);
  const deletedEntrySet = new Set(deletedEntryIds);
  const deletedCommentSet = new Set(deletedCommentIds);
  const entries = sanitizeEntries(d.entries).filter((e) => !deletedEntrySet.has(e.id));
  const recordComments = sanitizeComments(d.recordComments).filter((c) => !deletedCommentSet.has(c.id));
  const deletedProblemNoteIds = sanitizeIdList(d.deletedProblemNoteIds);
  const deletedProblemNoteSet = new Set(deletedProblemNoteIds);
  const problemNotes = sanitizeProblemNotes(d.problemNotes).filter((n) => !deletedProblemNoteSet.has(n.id));
  const deletedReplyIds = sanitizeIdList(d.deletedReplyIds);
  const deletedReplySet = new Set(deletedReplyIds);
  const replies = sanitizeReplies(d.replies).filter((r) => !deletedReplySet.has(r.id));
  const deletedTalkMessageIds = sanitizeIdList(d.deletedTalkMessageIds);
  const deletedTalkMessageSet = new Set(deletedTalkMessageIds);
  const talkMessages = sanitizeTalkMessages(d.talkMessages).filter((m) => !deletedTalkMessageSet.has(m.id));
  const deletedIssueDraftIds = sanitizeIdList(d.deletedIssueDraftIds);
  const deletedIssueDraftSet = new Set(deletedIssueDraftIds);
  const issueDrafts = sanitizeIssueDrafts(d.issueDrafts).filter((x) => !deletedIssueDraftSet.has(x.id));
  const patrolHealthLogs = sanitizeHealthLogs(d.patrolHealthLogs);
  // 提案履歴は読み込み時点で整理する（審査済みは直近20件、落とした分は墓標へ）
  const { noteProposals, prunedNoteProposalIds, appliedProposalChecks } =
    pruneNoteProposalHistory(
      sanitizeNoteProposals(d.noteProposals),
      sanitizeIdList(d.prunedNoteProposalIds),
      sanitizeAppliedProposalChecks(d.appliedProposalChecks)
    );
  const lastSeen = asString(d.lastSeenRecordAt);
  const lastPatrol = asString(d.lastPatrolAt);
  const sanitized: MusePatrolDoc = {
    versionId: asString(d.versionId) || createMusePatrolId('mpv', asString(d.updatedAt) || new Date().toISOString()),
    updatedAt: asString(d.updatedAt),
    entries,
    patternsText: asString(d.patternsText),
    patternsUpdatedAt: asString(d.patternsUpdatedAt),
    recordComments,
    problemNotes,
    deletedProblemNoteIds,
    talkMessages,
    deletedTalkMessageIds,
    deletedEntryIds,
    deletedCommentIds,
    replies,
    deletedReplyIds,
    lastSeenRecordAt: lastSeen || null,
    lastPatrolAt: lastPatrol || null,
    recommendations: sanitizeRecommendations(d.recommendations),
    recommendationsUpdatedAt: asString(d.recommendationsUpdatedAt),
    topicRecommendations: sanitizeTopicRecommendations(d.topicRecommendations),
    topicRecommendationsUpdatedAt: asString(d.topicRecommendationsUpdatedAt),
    topicHistory: sanitizeTopicHistory(d.topicHistory),
    instructionsText: asString(d.instructionsText) || SCIENCE_PATROL_INSTRUCTIONS_TEXT,
    instructionsVersion: asVersion(d.instructionsVersion) || SCIENCE_PATROL_INSTRUCTIONS_VERSION,
    instructionsUpdatedAt: asString(d.instructionsUpdatedAt) || SCIENCE_PATROL_INSTRUCTIONS_SEED_AT,
    issueDrafts,
    deletedIssueDraftIds,
    patrolHealthLogs,
    noteProposals,
    prunedNoteProposalIds,
    appliedProposalChecks,
    inboxSeenAt: sanitizeInboxSeenAt(d.inboxSeenAt),
    homeNewArrivalSeenAt: asString(d.homeNewArrivalSeenAt),
    sideMemoReplies: sanitizeSideMemoReplies(d.sideMemoReplies),
    reviewProposals: sanitizeReviewProposals(d.reviewProposals),
    explanationInbox: sanitizeExplanationInbox(d.explanationInbox),
  };
  // 将来の版が足した知らない項目は落とさず持ち越す（v128）
  Object.assign(sanitized, extractUnknownPatrolFields(d));
  return sanitized;
}

/**
 * 2つのドキュメントをマージする。
 * - エントリ・短評: ID の和集合から墓標を引く（片方だけが持つ新しい書き込みを消さない）
 * - パターン一覧: patternsUpdatedAt が新しい方のテキスト
 * - 見た印・最終巡回: 新しい方
 * - updatedAt / versionId: 原則は updatedAt が新しい方（同点なら引数 b 側＝クラウド側）。
 *   ただし合体結果の中身がどちらの入力とも違う（＝合体で新しい状態が生まれた）
 *   場合は、版印を新規発行する（v128。版印が進まないと受信側が「変更なし」と
 *   誤判定し、返信だけの差分が取り込まれなかった 2026-11-27 の事故の対策）
 */
export function mergeMusePatrolDocs(
  a: MusePatrolDoc | null,
  b: MusePatrolDoc | null
): MusePatrolDoc | null {
  const ca = sanitizeMusePatrolDoc(a);
  const cb = sanitizeMusePatrolDoc(b);
  if (!ca) return cb;
  if (!cb) return ca;

  const deletedEntryIds = Array.from(new Set([...ca.deletedEntryIds, ...cb.deletedEntryIds]));
  const deletedCommentIds = Array.from(new Set([...ca.deletedCommentIds, ...cb.deletedCommentIds]));
  const deletedEntrySet = new Set(deletedEntryIds);
  const deletedCommentSet = new Set(deletedCommentIds);

  const entryById = new Map<string, MusePatrolEntry>();
  for (const e of [...ca.entries, ...cb.entries]) {
    if (!deletedEntrySet.has(e.id)) entryById.set(e.id, e);
  }
  const entries = Array.from(entryById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const commentById = new Map<string, MusePatrolRecordComment>();
  for (const c of [...ca.recordComments, ...cb.recordComments]) {
    if (!deletedCommentSet.has(c.id)) commentById.set(c.id, c);
  }
  const recordComments = Array.from(commentById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const deletedProblemNoteIds = Array.from(
    new Set([...ca.deletedProblemNoteIds, ...cb.deletedProblemNoteIds])
  );
  const deletedProblemNoteSet = new Set(deletedProblemNoteIds);
  const problemNoteById = new Map<string, MusePatrolProblemNote>();
  for (const n of [...ca.problemNotes, ...cb.problemNotes]) {
    if (deletedProblemNoteSet.has(n.id)) continue;
    const prev = problemNoteById.get(n.id);
    // v417: 目印（解説の該当箇所）を持つ写しを優先する。目印なしの古い写し
    // （旧版端末・古い同期ファイル）が後から合体しても目印を消さない。
    const hasAnchor = (x: MusePatrolProblemNote) =>
      Boolean(x.explanationQuote?.trim() || x.explanationSectionTitle?.trim());
    if (!prev || hasAnchor(n) || !hasAnchor(prev)) problemNoteById.set(n.id, n);
  }
  const problemNotes = Array.from(problemNoteById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const deletedReplyIds = Array.from(new Set([...ca.deletedReplyIds, ...cb.deletedReplyIds]));
  const deletedReplySet = new Set(deletedReplyIds);
  const replyById = new Map<string, MusePatrolReply>();
  for (const r of [...ca.replies, ...cb.replies]) {
    if (!deletedReplySet.has(r.id)) replyById.set(r.id, r);
  }
  const replies = Array.from(replyById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const deletedTalkMessageIds = Array.from(
    new Set([...ca.deletedTalkMessageIds, ...cb.deletedTalkMessageIds])
  );
  const deletedTalkMessageSet = new Set(deletedTalkMessageIds);
  const talkById = new Map<string, MusePatrolTalkMessage>();
  for (const m of [...ca.talkMessages, ...cb.talkMessages]) {
    if (!deletedTalkMessageSet.has(m.id)) talkById.set(m.id, m);
  }
  const talkMessages = Array.from(talkById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const deletedIssueDraftIds = Array.from(
    new Set([...ca.deletedIssueDraftIds, ...cb.deletedIssueDraftIds])
  );
  const deletedIssueDraftSet = new Set(deletedIssueDraftIds);
  const issueDraftById = new Map<string, MusePatrolIssueDraft>();
  for (const dft of [...ca.issueDrafts, ...cb.issueDrafts]) {
    if (!deletedIssueDraftSet.has(dft.id)) issueDraftById.set(dft.id, dft);
  }
  const issueDrafts = Array.from(issueDraftById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const healthLogById = new Map<string, MusePatrolHealthLog>();
  for (const h of [...ca.patrolHealthLogs, ...cb.patrolHealthLogs]) {
    healthLogById.set(h.id, h);
  }
  const patrolHealthLogs = Array.from(healthLogById.values())
    .sort((x, y) => (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0))
    .slice(-PATROL_HEALTH_LOG_LIMIT);

  // ノート提案: ID の和集合。同じIDは審査状態が新しい方を残す
  const proposalById = new Map<string, MuseNoteProposal>();
  for (const p of [...ca.noteProposals, ...cb.noteProposals]) {
    const prev = proposalById.get(p.id);
    proposalById.set(p.id, prev ? pickNoteProposalWinner(prev, p) : p);
  }
  // 履歴整理の墓標は両側の和集合。落とした提案は再送されても復活させず、
  // 合体結果にも同じ整理（審査済み直近20件）を通す
  const { noteProposals, prunedNoteProposalIds, appliedProposalChecks } =
    pruneNoteProposalHistory(
      Array.from(proposalById.values()).sort((x, y) =>
        x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
      ),
      Array.from(
        new Set([...(ca.prunedNoteProposalIds || []), ...(cb.prunedNoteProposalIds || [])])
      ),
      mergeAppliedProposalChecks([
        ca.appliedProposalChecks || [],
        cb.appliedProposalChecks || [],
      ])
    );

  // 付箋メモへの返信: ID の和集合（巡回が書いた返信を消さない）
  const sideMemoReplyById = new Map<string, MuseSideMemoReply>();
  for (const r of [...(ca.sideMemoReplies || []), ...(cb.sideMemoReplies || [])]) {
    sideMemoReplyById.set(r.id, r);
  }
  const sideMemoReplies = Array.from(sideMemoReplyById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  // 復習リスト提案: ID の和集合（提案は不変なので先に見つけた方を残す）
  const reviewProposalById = new Map<string, MuseReviewProposal>();
  for (const rp of [...(ca.reviewProposals || []), ...(cb.reviewProposals || [])]) {
    if (!reviewProposalById.has(rp.id)) reviewProposalById.set(rp.id, rp);
  }
  const reviewProposals = Array.from(reviewProposalById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  // 解説の取り込み箱: ID の和集合。同じIDは審査状態が進んだ方を残す
  const explanationInboxById = new Map<string, MuseExplanationInboxItem>();
  for (const item of [...(ca.explanationInbox || []), ...(cb.explanationInbox || [])]) {
    const prev = explanationInboxById.get(item.id);
    explanationInboxById.set(item.id, prev ? pickExplanationInboxWinner(prev, item) : item);
  }
  const explanationInbox = Array.from(explanationInboxById.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );

  const patternsWinner = ca.patternsUpdatedAt > cb.patternsUpdatedAt ? ca : cb;
  const recsWinner = ca.recommendationsUpdatedAt > cb.recommendationsUpdatedAt ? ca : cb;
  const topicsWinner =
    ca.topicRecommendationsUpdatedAt > cb.topicRecommendationsUpdatedAt ? ca : cb;
  // 復習トピックの履歴（v198〜）: 差し替えで採用されなかった側のセットを履歴へ退避する。
  // キーはそのセット自身の topicsUpdatedAt で、両側の履歴との和集合で寄せるため、
  // 複数端末が同じ差し替えを見ても履歴は1件に収束し、再同期でも増えない。
  // 今のセット（採用側）は退避しない（次の差し替えで初めて履歴になる）。
  const topicsLoser = topicsWinner === ca ? cb : ca;
  const archivedTopicSet: MusePatrolTopicHistoryEntry[] =
    topicsLoser.topicRecommendationsUpdatedAt &&
    topicsLoser.topicRecommendationsUpdatedAt !== topicsWinner.topicRecommendationsUpdatedAt &&
    topicsLoser.topicRecommendations.length > 0
      ? [
          {
            topicsUpdatedAt: topicsLoser.topicRecommendationsUpdatedAt,
            archivedAt: new Date().toISOString(),
            topics: topicsLoser.topicRecommendations,
          },
        ]
      : [];
  const topicHistory = sanitizeTopicHistory([
    ...ca.topicHistory,
    ...cb.topicHistory,
    ...archivedTopicSet,
  ]);
  const instructionsWinner =
    ca.instructionsUpdatedAt > cb.instructionsUpdatedAt ? ca : cb;
  const newer = ca.updatedAt > cb.updatedAt ? ca : cb;
  const maxOrNull = (x: string | null, y: string | null): string | null => {
    if (!x) return y;
    if (!y) return x;
    return x >= y ? x : y;
  };

  const mergedDoc: MusePatrolDoc = {
    versionId: newer.versionId,
    updatedAt: newer.updatedAt || olderFallback(ca.updatedAt, cb.updatedAt),
    entries,
    patternsText: patternsWinner.patternsText,
    patternsUpdatedAt: patternsWinner.patternsUpdatedAt,
    recordComments,
    problemNotes,
    deletedProblemNoteIds,
    talkMessages,
    deletedTalkMessageIds,
    deletedEntryIds,
    deletedCommentIds,
    replies,
    deletedReplyIds,
    lastSeenRecordAt: maxOrNull(ca.lastSeenRecordAt, cb.lastSeenRecordAt),
    lastPatrolAt: maxOrNull(ca.lastPatrolAt, cb.lastPatrolAt),
    recommendations: recsWinner.recommendations,
    recommendationsUpdatedAt: recsWinner.recommendationsUpdatedAt,
    topicRecommendations: topicsWinner.topicRecommendations,
    topicRecommendationsUpdatedAt: topicsWinner.topicRecommendationsUpdatedAt,
    topicHistory,
    instructionsText: instructionsWinner.instructionsText,
    instructionsVersion: instructionsWinner.instructionsVersion,
    instructionsUpdatedAt: instructionsWinner.instructionsUpdatedAt,
    issueDrafts,
    deletedIssueDraftIds,
    patrolHealthLogs,
    noteProposals,
    prunedNoteProposalIds,
    appliedProposalChecks,
    inboxSeenAt: Object.fromEntries(
      (['comments', 'entries', 'talk', 'proposals', 'recommendations', 'sideMemo', 'explanations'] as const)
        .map((kind) => {
          const v = maxOrNull(ca.inboxSeenAt?.[kind] || null, cb.inboxSeenAt?.[kind] || null);
          return v ? [kind, v] : null;
        })
        .filter((x): x is [MuseInboxKind, string] => x !== null)
    ) as MuseInboxSeenAt,
    homeNewArrivalSeenAt:
      maxOrNull(ca.homeNewArrivalSeenAt || null, cb.homeNewArrivalSeenAt || null) || '',
    sideMemoReplies,
    reviewProposals,
    explanationInbox,
  };
  // 知らない項目は両側の和集合で持ち越す（同名なら updatedAt が新しい方を優先）
  const olderDoc = newer === ca ? cb : ca;
  Object.assign(
    mergedDoc,
    extractUnknownPatrolFields(olderDoc as unknown as Record<string, unknown>),
    extractUnknownPatrolFields(newer as unknown as Record<string, unknown>)
  );
  // 合体で新しい状態が生まれたら版印を新規発行する（v128）
  const mergedKey = musePatrolContentKey(mergedDoc);
  if (mergedKey !== musePatrolContentKey(ca) && mergedKey !== musePatrolContentKey(cb)) {
    const now = new Date().toISOString();
    mergedDoc.updatedAt = now;
    mergedDoc.versionId = createMusePatrolId('mpv', now);
  }
  return mergedDoc;
}

function olderFallback(x: string, y: string): string {
  return x || y || '';
}

// v277: 巡回ドキュメントはDexie（IndexedDB）へ移行する（localStorage上限対策）。
// 件数は日記＋講評＋書き込みの合計で検証する。
export const countMusePatrolDocJson: CollectionCountOf = (json: string): number | null => {
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
    return n(parsed.entries) + n(parsed.recordComments) + n(parsed.problemNotes);
  } catch {
    return null;
  }
};

export function loadMusePatrol(): MusePatrolDoc | null {
  void ensureDexieCollectionMigration(MUSE_PATROL_STORAGE_KEY, countMusePatrolDocJson);
  const cached = getDexieCollectionCache(MUSE_PATROL_STORAGE_KEY);
  if (cached !== null) {
    try {
      return sanitizeMusePatrolDoc(JSON.parse(cached));
    } catch {
      /* キャッシュが壊れていたら旧へフォールバック */
    }
  }
  try {
    const raw = localStorage.getItem(MUSE_PATROL_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeMusePatrolDoc(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveMusePatrol(doc: MusePatrolDoc | null): void {
  try {
    if (doc) {
      persistDexieCollection(MUSE_PATROL_STORAGE_KEY, JSON.stringify(doc), countMusePatrolDocJson);
    } else {
      localStorage.removeItem(MUSE_PATROL_STORAGE_KEY);
    }
  } catch {
    /* storage unavailable */
  }
}

/** 短評を記録IDごとに引ける形にする（保管庫の表示用） */
export function groupMuseCommentsByRecordId(
  doc: MusePatrolDoc | null
): Record<string, MusePatrolRecordComment[]> {
  const out: Record<string, MusePatrolRecordComment[]> = {};
  if (!doc) return out;
  for (const c of doc.recordComments) {
    if (!out[c.recordId]) out[c.recordId] = [];
    out[c.recordId].push(c);
  }
  return out;
}

/** ミス記録への書き込みを問題IDごとに引ける形にする（ノート・ミス記録画面の表示用） */
export function groupMuseProblemNotesByProblemId(
  doc: MusePatrolDoc | null
): Record<string, MusePatrolProblemNote[]> {
  const out: Record<string, MusePatrolProblemNote[]> = {};
  if (!doc) return out;
  for (const n of doc.problemNotes) {
    if (!out[n.problemId]) out[n.problemId] = [];
    out[n.problemId].push(n);
  }
  return out;
}

/** 短評の「記録×問題」キー。problemId が空なら回全体への一言 */
export function museCommentProblemKey(recordId: string, problemId?: string): string {
  return `${recordId}::${problemId || ''}`;
}

/** 短評を「記録×問題」ごとに引ける形にする（保管庫のセクション下表示用） */
export function groupMuseCommentsByRecordProblem(
  doc: MusePatrolDoc | null
): Record<string, MusePatrolRecordComment[]> {
  const out: Record<string, MusePatrolRecordComment[]> = {};
  if (!doc) return out;
  for (const c of doc.recordComments) {
    const key = museCommentProblemKey(c.recordId, c.problemId);
    if (!out[key]) out[key] = [];
    out[key].push(c);
  }
  return out;
}

/**
 * 講評の「関連する問題」への表示1件（v358〜）。
 * 講評は急所ごとに書き、代表の問題（problemId）の下に出る。同じ回の
 * 他の問題にも触れている講評は、その問題の下にも細く畳んで出すための形。
 * note は related 側の「この問題との関係」の補足。
 */
export interface MuseRelatedCommentPlacement {
  comment: MusePatrolRecordComment;
  note?: string;
}

/**
 * 同じ記録の関連問題ごとに講評を引ける形にする（保管庫のセクション下表示用、v358〜）。
 * 出すのは related.recordId が講評自身の recordId と同じものだけ。
 * 過去の回への関連は出さない（保管庫が過去の講評で埋まるため）。
 * 代表問題自身への関連と、同じ講評の同じ問題への重複関連は二重表示しない。
 */
export function groupRelatedMuseCommentsByRecordProblem(
  doc: MusePatrolDoc | null
): Record<string, MuseRelatedCommentPlacement[]> {
  const out: Record<string, MuseRelatedCommentPlacement[]> = {};
  if (!doc) return out;
  for (const c of doc.recordComments) {
    const seen = new Set<string>();
    for (const rel of c.related || []) {
      if (!rel.problemId) continue;
      if (rel.recordId !== c.recordId) continue;
      if (rel.problemId === c.problemId) continue;
      if (seen.has(rel.problemId)) {
        // 重複関連は1件に寄せる。関係メモは空でない方を残す
        const key = museCommentProblemKey(c.recordId, rel.problemId);
        const existing = (out[key] || []).find((p) => p.comment.id === c.id);
        if (existing && !existing.note && rel.note) existing.note = rel.note;
        continue;
      }
      seen.add(rel.problemId);
      const key = museCommentProblemKey(c.recordId, rel.problemId);
      if (!out[key]) out[key] = [];
      out[key].push({ comment: c, ...(rel.note ? { note: rel.note } : {}) });
    }
  }
  return out;
}

/** 返信を返信先IDごとに引ける形にする（ノート・保管庫の表示用） */
export function groupMuseRepliesByTargetId(
  doc: MusePatrolDoc | null
): Record<string, MusePatrolReply[]> {
  const out: Record<string, MusePatrolReply[]> = {};
  if (!doc) return out;
  for (const r of doc.replies) {
    if (!out[r.targetId]) out[r.targetId] = [];
    out[r.targetId].push(r);
  }
  return out;
}

/**
 * 「いま書いている人」の端末ごとの設定（同期しない）。
 * 颯の端末は user（既定）、巡回 Muse のブラウザでは muse に切り替えて使う。
 */
export const MUSE_PATROL_WRITER_STORAGE_KEY = 'science_muse_patrol_writer';

export function loadPatrolWriter(): MusePatrolAuthor {
  try {
    return localStorage.getItem(MUSE_PATROL_WRITER_STORAGE_KEY) === 'muse' ? 'muse' : 'user';
  } catch {
    return 'user';
  }
}

export function savePatrolWriter(author: MusePatrolAuthor): void {
  try {
    localStorage.setItem(MUSE_PATROL_WRITER_STORAGE_KEY, author);
  } catch {
    /* storage unavailable */
  }
}

/**
 * まだ見ていない保管庫記録の件数。
 * records は createdAt を持つ記録の配列（保管庫＋本番保管庫の全件）。
 * 見た印が無い（未巡回）場合は全件が未見。
 */
export function countUnseenRecords(
  records: Array<{ createdAt?: string }>,
  doc: MusePatrolDoc | null
): number {
  const seenAt = doc?.lastSeenRecordAt || null;
  if (!seenAt) return records.length;
  return records.filter((r) => (r.createdAt || '') > seenAt).length;
}

/** 君宛て受信箱の1行（v208〜）。巡回・Muse から君への新着を種類ごとにまとめたもの */
export interface MuseUserInboxItem {
  kind: MuseInboxKind;
  /** 種類バッジの文言 */
  label: string;
  /** 行の見出し */
  title: string;
  /** 一番新しいものの日時 ISO */
  createdAt: string;
  /** その種類の件数（講評は件数、日記は最新1件、提案は審査待ち件数） */
  count: number;
  /** 未読か（既読時刻が未設定の種類は基準未確定として未読にしない。提案の審査待ちは常に対象） */
  unread: boolean;
  /** 講評のジャンプ先の記録ID（講評の行だけ） */
  recordId?: string;
  /** 付箋メモ返信のジャンプ先の問題ID（付箋メモの行だけ。v211〜） */
  problemId?: string;
}

const INBOX_LABELS: Record<MuseInboxKind, string> = {
  comments: '講評',
  entries: '日記',
  talk: 'トーク',
  proposals: '提案',
  recommendations: 'おすすめ',
  sideMemo: '付箋メモ',
  explanations: '解説',
};

/**
 * 君宛て受信箱を組み立てる（v208〜）。
 * 既存の未対応Inbox（君の書き込みで巡回が未返事のもの）とは逆向きで、
 * こちらは巡回・Muse から君への新着。新しい順に並べる。
 */
export function buildUserInbox(doc: MusePatrolDoc | null): MuseUserInboxItem[] {
  if (!doc) return [];
  const seen = doc.inboxSeenAt || {};
  const isUnread = (kind: MuseInboxKind, createdAt: string): boolean =>
    !!seen[kind] && !!createdAt && createdAt > (seen[kind] as string);
  const items: MuseUserInboxItem[] = [];

  const museComments = (doc.recordComments || []).filter((c) => c.author === 'muse');
  if (museComments.length > 0) {
    const byRecord = new Map<string, MusePatrolRecordComment[]>();
    for (const c of museComments) {
      const arr = byRecord.get(c.recordId) || [];
      arr.push(c);
      byRecord.set(c.recordId, arr);
    }
    const groups = Array.from(byRecord.entries())
      .map(([recordId, comments]) => ({
        recordId,
        comments,
        latest: comments.reduce((m, c) => (c.createdAt > m ? c.createdAt : m), ''),
      }))
      .sort((a, b) => (a.latest < b.latest ? 1 : -1))
      .slice(0, 3);
    for (const g of groups) {
      items.push({
        kind: 'comments',
        label: INBOX_LABELS.comments,
        title: `講評${g.comments.length}件`,
        createdAt: g.latest,
        count: g.comments.length,
        unread: isUnread('comments', g.latest),
        recordId: g.recordId,
      });
    }
  }

  const museEntries = (doc.entries || []).filter((e) => e.author === 'muse');
  if (museEntries.length > 0) {
    const latest = museEntries[museEntries.length - 1];
    items.push({
      kind: 'entries',
      label: INBOX_LABELS.entries,
      title: '巡回日記',
      createdAt: latest.createdAt,
      count: 1,
      unread: isUnread('entries', latest.createdAt),
    });
  }

  const museTalk = (doc.talkMessages || []).filter((m) => m.author === 'muse');
  if (museTalk.length > 0) {
    const latest = museTalk[museTalk.length - 1];
    items.push({
      kind: 'talk',
      label: INBOX_LABELS.talk,
      title: latest.problemTitle ? `返信：${latest.problemTitle}` : '巡回からの返信',
      createdAt: latest.createdAt,
      count: 1,
      unread: isUnread('talk', latest.createdAt),
    });
  }

  const pendingProposals = (doc.noteProposals || []).filter((p) => p.status === 'pending');
  if (pendingProposals.length > 0) {
    const latest = pendingProposals.reduce((m, p) => (p.createdAt > m ? p.createdAt : m), '');
    items.push({
      kind: 'proposals',
      label: INBOX_LABELS.proposals,
      title: `ノート提案 審査待ち ${pendingProposals.length}件`,
      createdAt: latest,
      count: pendingProposals.length,
      unread: true,
    });
  }

  if ((doc.recommendations || []).length > 0 && doc.recommendationsUpdatedAt) {
    items.push({
      kind: 'recommendations',
      label: INBOX_LABELS.recommendations,
      title: `次のおすすめ ${doc.recommendations.length}件`,
      createdAt: doc.recommendationsUpdatedAt,
      count: doc.recommendations.length,
      unread: isUnread('recommendations', doc.recommendationsUpdatedAt),
    });
  }

  const sideMemoReplies = doc.sideMemoReplies || [];
  if (sideMemoReplies.length > 0) {
    const latest = sideMemoReplies[sideMemoReplies.length - 1];
    items.push({
      kind: 'sideMemo',
      label: INBOX_LABELS.sideMemo,
      title: latest.problemTitle ? `付箋メモに返信：${latest.problemTitle}` : '付箋メモに返信',
      createdAt: latest.createdAt,
      count: sideMemoReplies.length,
      unread: isUnread('sideMemo', latest.createdAt),
      problemId: latest.problemId,
    });
  }

  // 解説の取り込み箱（v238〜）: 届いた分・確認待ち・取り込めなかった分を1行にまとめる。
  // 取り込み済みだけの時は「解説が◯問届きました」として既読時刻で未読判定する。
  const explanationInbox = doc.explanationInbox || [];
  if (explanationInbox.length > 0) {
    const waiting = explanationInbox.filter(
      (i) => i.status === 'pending' || i.status === 'duplicate' || i.status === 'error'
    );
    const applied = explanationInbox.filter((i) => i.status === 'applied');
    if (waiting.length > 0) {
      const latest = waiting.reduce((m, i) => (i.createdAt > m ? i.createdAt : m), '');
      const needsDecision = waiting.filter((i) => i.status !== 'pending').length;
      items.push({
        kind: 'explanations',
        label: INBOX_LABELS.explanations,
        title:
          needsDecision > 0
            ? `解説が${waiting.length}問届きました（確認待ち${needsDecision}件）`
            : `解説が${waiting.length}問届きました`,
        createdAt: latest,
        count: waiting.length,
        unread: true,
      });
    } else if (applied.length > 0) {
      const latest = applied.reduce(
        (m, i) => ((i.appliedAt || i.createdAt) > m ? i.appliedAt || i.createdAt : m),
        ''
      );
      items.push({
        kind: 'explanations',
        label: INBOX_LABELS.explanations,
        title: `解説が${applied.length}問届きました`,
        createdAt: latest,
        count: applied.length,
        unread: isUnread('explanations', latest),
      });
    }
  }

  items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return items;
}

/**
 * その種類が既読済みか（v291）。既読時刻が設定済みで、その種類の最新項目
 * より後（または項目自体が無い）なら true。markInboxSeen はこの時
 * 何も変えない（時刻を進めると無駄な自動同期が発火するため）。
 * 解説は取り込み済み分だけで判定する（確認待ちは既読では消えないため、
 * 既読時刻を進めても表示は変わらない）。
 */
export function isInboxKindSeen(doc: MusePatrolDoc | null, kind: MuseInboxKind): boolean {
  if (!doc) return false;
  const seenAt = doc.inboxSeenAt?.[kind];
  if (!seenAt) return false;
  const maxOf = (times: (string | undefined)[]): string =>
    times.reduce<string>((m, t) => (t && t > m ? t : m), '');
  let latest = '';
  switch (kind) {
    case 'comments':
      latest = maxOf((doc.recordComments || []).filter((c) => c.author === 'muse').map((c) => c.createdAt));
      break;
    case 'entries':
      latest = maxOf((doc.entries || []).filter((e) => e.author === 'muse').map((e) => e.createdAt));
      break;
    case 'talk':
      latest = maxOf((doc.talkMessages || []).filter((m) => m.author === 'muse').map((m) => m.createdAt));
      break;
    case 'proposals':
      latest = maxOf((doc.noteProposals || []).filter((p) => p.status === 'pending').map((p) => p.createdAt));
      break;
    case 'recommendations':
      latest = (doc.recommendations || []).length > 0 ? doc.recommendationsUpdatedAt || '' : '';
      break;
    case 'sideMemo':
      latest = maxOf((doc.sideMemoReplies || []).map((r) => r.createdAt));
      break;
    case 'explanations':
      latest = maxOf(
        (doc.explanationInbox || [])
          .filter((i) => i.status === 'applied')
          .map((i) => i.appliedAt || i.createdAt)
      );
      break;
  }
  return seenAt >= latest;
}

/** 受信箱の未読合計（ホームのバッジ用。提案は審査待ち件数で数える） */
export function countUserInboxUnread(doc: MusePatrolDoc | null): number {
  return buildUserInbox(doc)
    .filter((i) => i.unread)
    .reduce((n, i) => n + (i.kind === 'proposals' || i.kind === 'explanations' ? i.count : 1), 0);
}

/**
 * ホームの「Museからの新着」カードを出すか（v287〜）。
 * 未読があり、かつカードを既読にした時刻より新しい新着がある時だけ出す。
 * 既読にした同じ新着では再表示せず、新しい巡回・提案・返信が来たら再び出る。
 */
export function shouldShowHomeNewArrivalCard(doc: MusePatrolDoc | null): boolean {
  if (!doc) return false;
  const seenAt = doc.homeNewArrivalSeenAt || '';
  return buildUserInbox(doc).some((i) => i.unread && i.createdAt > seenAt);
}

/**
 * 解説到着カードの取り込み済み分を出すか（v287〜）。
 * 既読時刻（inboxSeenAt.explanations）より新しい取り込みがある時だけ出す。
 * 確認待ち（duplicate / error / pending）はこの判定の対象外で常に出す。
 */
export function shouldShowAppliedExplanationNotice(
  items: MuseExplanationInboxItem[] | null | undefined,
  seenAt: string | null | undefined
): boolean {
  const applied = (items || []).filter((i) => i.status === 'applied');
  if (applied.length === 0) return false;
  const latest = applied.reduce(
    (m, i) => ((i.appliedAt || i.createdAt) > m ? i.appliedAt || i.createdAt : m),
    ''
  );
  return latest > (seenAt || '');
}

/**
 * 付箋メモの未読件数（v226〜、問題画面とホームのバッジ用）。
 * 既読基準 inboxSeenAt.sideMemo より新しい返信があるメモの数を数える
 * （同じメモに返信が複数あっても1件。ハイライト・点滅と同じ判定）。
 * memoIds を渡すと、その範囲（今の問題のメモ等）だけに絞る。
 * 基準未設定の間は未読洪水を防ぐため0（受信箱と同じ扱い）。
 */
export function countUnreadSideMemos(
  doc: MusePatrolDoc | null,
  memoIds?: Iterable<string>
): number {
  const seenAt = doc?.inboxSeenAt?.sideMemo || '';
  if (!doc || !seenAt) return 0;
  const valid = memoIds ? new Set(memoIds) : null;
  const unread = new Set<string>();
  for (const r of doc.sideMemoReplies || []) {
    if (r.createdAt > seenAt && (!valid || valid.has(r.memoId))) unread.add(r.memoId);
  }
  return unread.size;
}

/**
 * 巡回ステータスの表示文（v208〜）。巡回は毎夜21時ごろの前提で、
 * 直近の予定時刻を過ぎても lastPatrolAt がそれより前なら「まだ」。
 */
export function patrolStatusLabel(
  lastPatrolAt: string | null,
  now: Date = new Date()
): { done: boolean; text: string } {
  // 巡回は日本時間21時ごろ。端末のタイムゾーンに依らず日本時間で判定する
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const slotJst = new Date(jst);
  slotJst.setUTCHours(21, 0, 0, 0);
  const afterSlot = jst.getTime() >= slotJst.getTime();
  if (!afterSlot) slotJst.setUTCDate(slotJst.getUTCDate() - 1);
  const slotMs = slotJst.getTime() - 9 * 60 * 60 * 1000;
  const done = !!lastPatrolAt && new Date(lastPatrolAt).getTime() >= slotMs - 60 * 60 * 1000;
  const nextLabel = afterSlot && done ? '次回：明夜21時ごろ' : '次回：今夜21時ごろ';
  if (!lastPatrolAt) return { done: false, text: `巡回：まだ記録なし／${nextLabel}` };
  return {
    done,
    text: done ? `昨夜の巡回：済み／${nextLabel}` : `昨夜の巡回：まだ／${nextLabel}`,
  };
}
