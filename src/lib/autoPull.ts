/**
 * 端末間も直通（自動受信）の判定。
 *
 * 巡回ファイル直通（usePatrolDirectPull）と同じ考え方で、端末同士の
 * データも同期ボタンを押さずに受け取る。確認はクラウドの更新時刻
 * （meta の updatedAt）だけを見る軽いもので、新しくなっていたら
 * 既存の受信・合体（pullViaCloudflare）を自動実行する。
 *
 * 歯止め:
 * - 文字入力中・モーダル表示中・演習タイマー中は合体を保留し、
 *   安全なタイミングで保留分を適用する（書きかけを消さないため）
 * - 自分の送信で進んだ更新時刻は「自分の分」として扱い、
 *   受け取り直しのループを防ぐ（送信成功時に lastSyncedAt が
 *   サーバーの更新時刻へ進むので、通常は時刻比較だけで足りる）
 * - 受信直後は少し間を置いてから次の確認をする（クールダウン）
 * - 合体でローカルがクラウドと一致したら自動送信しない
 *   （受信→送信のピンポン防止。判定は shouldSkipAutoPush）
 */

export const AUTO_PULL_INTERVAL_MS = 2 * 60 * 1000;
/** 受信直後に次の確認まで置く間隔 */
export const AUTO_PULL_COOLDOWN_MS = 10 * 1000;
/** 保留が解けたかを見に行く間隔（ネットワークは使わない） */
export const AUTO_PULL_PENDING_RETRY_MS = 5 * 1000;
/** クラウド更新時刻と最終同期時刻の許容誤差（時計のずれ吸収） */
export const AUTO_PULL_SKEW_MS = 3000;

export type AutoPullDecision = 'pull' | 'none' | 'defer';

export interface AutoPullInput {
  /** 同期先が Cloudflare か（Gist は従来通り手動） */
  isCloudflare: boolean;
  /** 合言葉が設定されているか */
  hasKey: boolean;
  /** クラウドの更新時刻（meta.updatedAt）。無ければ null */
  cloudUpdatedAt: string | null;
  /** 最後に同期が確認できた時刻（送信・受信成功時にサーバー時刻へ進む） */
  lastSyncedAt: Date | null;
  /** 文字入力中・モーダル表示中・演習タイマー中など、合体を保留すべき状態か */
  blocked: boolean;
  /** 既に同期が走っているか */
  syncing: boolean;
  /** クールダウン終了時刻（epoch ms）。過ぎていれば確認してよい */
  cooldownUntil: number;
  now: number;
}

/**
 * クラウドの更新時刻を見て、自動受信すべきか／保留すべきか／何もしないかを決める。
 * 保留（defer）は「更新はあるが今は合体できない」場合だけ返す。
 */
export function decideAutoPull(input: AutoPullInput): AutoPullDecision {
  if (!input.isCloudflare || !input.hasKey) return 'none';
  if (!input.cloudUpdatedAt) return 'none';
  const cloudTime = new Date(input.cloudUpdatedAt).getTime();
  if (isNaN(cloudTime)) return 'none';
  const localTime = input.lastSyncedAt ? input.lastSyncedAt.getTime() : 0;
  // 自分の送信・受信で進んだ時刻以下なら、受け取るものは無い
  if (cloudTime <= localTime + AUTO_PULL_SKEW_MS) return 'none';
  if (input.syncing) return 'defer';
  if (input.now < input.cooldownUntil) return 'defer';
  if (input.blocked) return 'defer';
  return 'pull';
}

/** 未送信分の自己回復を試みる最小間隔（失敗時の連打防止） */
export const AUTO_PUSH_RECOVERY_MIN_INTERVAL_MS = 20 * 1000;

export interface AutoPushRecoveryInput {
  /** 自動保存トグルがONか（OFFは本人の設定として尊重し送らない） */
  autoSyncEnabled: boolean;
  /** 同期先の認証情報（合言葉／トークン）が設定されているか */
  backendReady: boolean;
  /** 起動直後のデータ読み込みが安定したか（読み込み途中の未完成な内容を送らない） */
  dataReady: boolean;
  /** 今のローカル内容の印。組み立て前は空文字 */
  localSignature: string;
  /** クラウドで確認済みの内容の印。一度も同期していなければ null */
  cloudSignature: string | null;
  /** 既に同期が走っているか */
  syncing: boolean;
  /** 編集直後のデバウンス送信が待機中か（そちらが送るので重ねない） */
  debouncePending: boolean;
  /** 文字入力中・モーダル表示中・演習タイマー中か（合体適用を割り込ませない） */
  blocked: boolean;
  /** 前回自己回復を試みた時刻（epoch ms） */
  lastAttemptAt: number;
  now: number;
}

/**
 * 未送信分の自己回復（v231）: 編集直後の自動送信を取りこぼしたまま
 * 「未同期あり」が残る問題への対策。起動時・画面復帰時・自動受信の
 * 後で、ローカルの印がクラウド確認済みの印と違う時だけ自動送信を
 * 発火させる。一致していれば送らない（ピンポン防止）し、クラウドの
 * 印が無い端末（未同期の新規端末）は受信から入るため送らない。
 */
export function decideAutoPushRecovery(input: AutoPushRecoveryInput): boolean {
  if (!input.autoSyncEnabled || !input.backendReady || !input.dataReady) return false;
  if (!input.localSignature || !input.cloudSignature) return false;
  if (input.localSignature === input.cloudSignature) return false;
  if (input.syncing || input.debouncePending || input.blocked) return false;
  if (input.now - input.lastAttemptAt < AUTO_PUSH_RECOVERY_MIN_INTERVAL_MS) return false;
  return true;
}

/**
 * ピンポン防止: 自動送信しようとしている内容が、クラウドで確認済みの
 * 内容と一致しているなら送信しない。受信・合体の結果がクラウドと
 * 同じになった端末が送り返すと、相手が受け取ってまた送り返す往復に
 * なるため。手動送信・強制送信には適用しない（呼び出し側で判定）。
 */
export function shouldSkipAutoPush(
  localSignature: string,
  cloudSignature: string | null
): boolean {
  return !!cloudSignature && localSignature === cloudSignature;
}

/**
 * 合体を保留すべき画面状態か。
 * - 文字入力欄（input / textarea / contentEditable）にフォーカスがある
 * - モーダル（aria-modal / role=dialog）が表示されている
 * 演習タイマーの判定は呼び出し側が exerciseSessions から行う。
 */
export function isAutoPullBlockedByDom(doc: Document): boolean {
  const active = doc.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (active.isContentEditable) return true;
  }
  if (doc.querySelector('[aria-modal="true"], [role="dialog"]')) return true;
  return false;
}

/** 演習タイマー（メモ演習・本番セット）が動いているか */
export function isExerciseTimerRunning(
  doc:
    | {
        memo?: { timer?: { status?: string } | null } | null;
        examSet?: { timer?: { status?: string } | null } | null;
        single?: { timer?: { status?: string } | null } | null;
      }
    | null
    | undefined
): boolean {
  if (!doc) return false;
  return doc.memo?.timer?.status === 'running' || doc.examSet?.timer?.status === 'running' || doc.single?.timer?.status === 'running';
}
