/**
 * Gemini API（Helium）の一時エラーに対する間隔を空けた自動再試行（v313）。
 *
 * 背景: 2026-12-14 の解説生成、2026-12-16 の本番セットメモ評価（2回連続）と、
 * 実使用の初回で 503（一時的な混雑）が続いた。短い間隔で送り直しても混雑が
 * 数分続いていれば全部弾かれるため、間隔を空けて待つ形にする。
 *
 * - 再試行するのは 5xx と通信失敗だけ。最大2回まで（初回＋2回＝最大3リクエスト）。
 *   失敗したリクエストも1日の回数枠を消費するため、回数は抑える（本人決定）。
 * - 待ち時間は 30秒 → 2分。
 * - 429（枠切れ）と 400/401/403（キー等）は再試行しても直らないので即エラー。
 * - 返信が空の場合も従来通り即エラー（再試行で直る根拠が無いため）。
 * - 中止（AbortSignal）は待機中でも送信中でも効く。fetch にも signal を渡す。
 * - 使用回数の記録は、応答が返ったリクエストごとに呼び出し側のコールバックで
 *   数える（再試行分もそれぞれ1回として数える。従来の数え方と同じ）。
 */

/** 再試行前の待ち時間（ミリ秒）。初回失敗後30秒、2回目失敗後2分。 */
export const GEMINI_RETRY_DELAYS_MS: readonly number[] = [30_000, 120_000];

/** 最大リクエスト数（初回＋再試行2回）。 */
export const GEMINI_MAX_ATTEMPTS = GEMINI_RETRY_DELAYS_MS.length + 1;

export type GeminiRetryStatus =
  | {
      phase: 'sending';
      /** 今送っている回数（1始まり） */
      attempt: number;
      maxAttempts: number;
    }
  | {
      phase: 'waiting';
      /** 失敗した回数（1始まり） */
      attempt: number;
      /** 次に送る回数（1始まり） */
      nextAttempt: number;
      maxAttempts: number;
      /** 次の送信までの待ち時間（ミリ秒） */
      waitMs: number;
      reason: 'server' | 'network';
      /** 5xx のときのステータスコード */
      status?: number;
    };

export interface GeminiRetryOptions {
  signal?: AbortSignal;
  onStatus?: (status: GeminiRetryStatus) => void;
  /** テスト用の差し替え（既定は GEMINI_RETRY_DELAYS_MS） */
  delaysMs?: readonly number[];
  /** テスト用の差し替え（既定は setTimeout ベースの中止可能な待機） */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** テスト用の差し替え（既定は global fetch） */
  fetchFn?: typeof fetch;
}

/** 本人が中止したことを表すエラー。呼び出し側は失敗と区別して表示できる。 */
export class GeminiRequestCancelledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiRequestCancelledError';
  }
}

export function isGeminiRequestCancelled(err: unknown): boolean {
  return err instanceof GeminiRequestCancelledError;
}

/**
 * 待ち・送信の状態を1行の文にする。
 * 例: 「評価中… 12秒」「混んでるので待ってます… 2回目まであと約25秒・経過40秒」
 */
export function geminiRetryStatusText(
  status: GeminiRetryStatus | null,
  elapsedSec: number,
  actionLabel: string,
  waitRemainingSec?: number
): string {
  if (!status || status.phase === 'sending') {
    if (status && status.attempt > 1) {
      return `混んでるので待ってます… ${status.attempt}回目を送信中・経過${elapsedSec}秒`;
    }
    return `${actionLabel}中… ${elapsedSec}秒`;
  }
  const remaining =
    waitRemainingSec !== undefined
      ? Math.max(0, Math.ceil(waitRemainingSec))
      : Math.ceil(status.waitMs / 1000);
  return `混んでるので待ってます… ${status.nextAttempt}回目まであと約${remaining}秒・経過${elapsedSec}秒`;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface GeminiGenerateContentArgs {
  endpoint: string;
  apiKey: string;
  body: unknown;
  /** 応答が返ったリクエストごとに呼ばれる（使用回数の記録用） */
  onResponseReceived: () => void;
  /** HTTPステータスから表示用メッセージを作る（既存の文面をそのまま使う） */
  errorMessage: (status: number) => string;
  networkErrorMessage: string;
  emptyErrorMessage: string;
  cancelledErrorMessage: string;
  extractText: (data: unknown) => string;
  options?: GeminiRetryOptions;
}

/**
 * generateContent を1回分（必要なら間隔を空けて最大2回まで再試行）実行し、
 * 返信テキストを返す。失敗時は表示用メッセージの Error を投げる。
 * 中止時は GeminiRequestCancelledError を投げる。
 */
export async function callGeminiGenerateContentWithRetry(
  args: GeminiGenerateContentArgs
): Promise<string> {
  const {
    endpoint,
    apiKey,
    body,
    onResponseReceived,
    errorMessage,
    networkErrorMessage,
    emptyErrorMessage,
    cancelledErrorMessage,
    extractText,
  } = args;
  const options = args.options ?? {};
  const delays = options.delaysMs ?? GEMINI_RETRY_DELAYS_MS;
  const maxAttempts = delays.length + 1;
  const sleep = options.sleep ?? abortableSleep;
  const fetchFn = options.fetchFn ?? fetch;
  const signal = options.signal;
  const cancelled = () => new GeminiRequestCancelledError(cancelledErrorMessage);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) throw cancelled();
    options.onStatus?.({ phase: 'sending', attempt, maxAttempts });

    let res: Response;
    try {
      res = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal,
      });
    } catch {
      if (signal?.aborted) throw cancelled();
      // 通信失敗: 応答が返っていないので使用回数は数えない（従来通り）
      if (attempt > delays.length) {
        throw new Error(networkErrorMessage);
      }
      const waitMs = delays[attempt - 1];
      options.onStatus?.({
        phase: 'waiting',
        attempt,
        nextAttempt: attempt + 1,
        maxAttempts,
        waitMs,
        reason: 'network',
      });
      try {
        await sleep(waitMs, signal);
      } catch {
        throw cancelled();
      }
      continue;
    }

    // 応答が返った時点で枠を1回分使っている（429・5xxも含む。再試行分も各1回）
    onResponseReceived();

    if (!res.ok) {
      const retryable = res.status >= 500;
      if (!retryable || attempt > delays.length) {
        throw new Error(errorMessage(res.status));
      }
      const waitMs = delays[attempt - 1];
      options.onStatus?.({
        phase: 'waiting',
        attempt,
        nextAttempt: attempt + 1,
        maxAttempts,
        waitMs,
        reason: 'server',
        status: res.status,
      });
      try {
        await sleep(waitMs, signal);
      } catch {
        throw cancelled();
      }
      continue;
    }

    const data: unknown = await res.json().catch(() => null);
    if (signal?.aborted) throw cancelled();
    const text = extractText(data);
    if (!text) {
      throw new Error(emptyErrorMessage);
    }
    return text;
  }

  // ここには来ない（ループ内で必ず return か throw する）
  throw new Error(networkErrorMessage);
}
