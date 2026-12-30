/**
 * 同期の通信量計測（v272）。
 *
 * 同期経路の fetch はすべて syncFetch を通し、送信本文・受信本文の
 * バイト数を数えて、端末ごとの「今日の累計」を localStorage に持つ。
 * 同期データには入れない（端末ごとの表示だけ）。日付が変われば0に戻り、
 * 過去日は保持しない。
 *
 * 測るのは実際に流れた本文のバイト数。大きい送信・受信は gzip 圧縮
 * される（v274）ので、その場合は圧縮後の量を数える。通信の細かい
 * 上乗せ分（ヘッダ等）は含まない（表示側に注記する）。
 *
 * 「前回」分と履歴は、間隔の空いた通信のまとまり単位で数える。1回の同期は
 * meta確認＋送信のように複数の fetch に分かれるため、直前の通信から
 * BURST_GAP_MS 以内に続いたものは同じ1回分として合算する。
 * 履歴は今日分を新しい順に最大50回まで持ち、日付が変われば消える（v273）。
 */

export const SYNC_TRAFFIC_STORAGE_KEY = "science_sync_traffic_today_v1";

/** この間隔以内に続いた通信は、同じ「1回分」として合算する */
export const SYNC_TRAFFIC_BURST_GAP_MS = 5_000;

/** 履歴に残す最大回数（今日分・新しい順） */
export const SYNC_TRAFFIC_HISTORY_LIMIT = 50;

/** これ以上の送信は履歴で太く目立たせる */
export const SYNC_TRAFFIC_HEAVY_SENT_BYTES = 100 * 1024;

export interface SyncTrafficEntry {
  /** 通信のまとまりが始まった時刻（epoch ms） */
  at: number;
  sentBytes: number;
  receivedBytes: number;
  /** 何の通信か（送信／受信／確認など。分からなければ「同期」） */
  label: string;
}

export interface SyncTrafficState {
  /** ローカル日付 YYYY-MM-DD */
  date: string;
  sentBytes: number;
  receivedBytes: number;
  /** 直近のまとまり（前回分） */
  lastSentBytes: number;
  lastReceivedBytes: number;
  /** 直近の通信時刻（epoch ms）。まとまり判定用 */
  lastAt: number;
  /** 今日の通信履歴（新しい順・最大50回） */
  history: SyncTrafficEntry[];
}

export function syncTrafficDateKey(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function emptySyncTraffic(now: Date): SyncTrafficState {
  return {
    date: syncTrafficDateKey(now),
    sentBytes: 0,
    receivedBytes: 0,
    lastSentBytes: 0,
    lastReceivedBytes: 0,
    lastAt: 0,
    history: [],
  };
}

function nonNegativeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/** 保存文字列を読む。壊れていたり日付が今日でなければ0から始める */
export function parseSyncTraffic(
  raw: string | null,
  now: Date,
): SyncTrafficState {
  if (!raw) return emptySyncTraffic(now);
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return emptySyncTraffic(now);
    if (parsed.date !== syncTrafficDateKey(now)) return emptySyncTraffic(now);
    return {
      date: parsed.date,
      sentBytes: nonNegativeNumber(parsed.sentBytes),
      receivedBytes: nonNegativeNumber(parsed.receivedBytes),
      lastSentBytes: nonNegativeNumber(parsed.lastSentBytes),
      lastReceivedBytes: nonNegativeNumber(parsed.lastReceivedBytes),
      lastAt: nonNegativeNumber(parsed.lastAt),
      history: parseSyncTrafficHistory(parsed.history),
    };
  } catch {
    return emptySyncTraffic(now);
  }
}

function cleanLabel(label: unknown): string {
  return typeof label === "string" && label.trim() ? label.trim() : "同期";
}

function parseSyncTrafficHistory(value: unknown): SyncTrafficEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: SyncTrafficEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const at = nonNegativeNumber((item as any).at);
    if (!at) continue;
    entries.push({
      at,
      sentBytes: nonNegativeNumber((item as any).sentBytes),
      receivedBytes: nonNegativeNumber((item as any).receivedBytes),
      label: cleanLabel((item as any).label),
    });
    if (entries.length >= SYNC_TRAFFIC_HISTORY_LIMIT) break;
  }
  return entries;
}

const CHECK_LABELS = new Set(["確認", "巡回確認"]);

/** 同じまとまりの中で種類が混ざった時の表示名（確認だけの時は確認のまま） */
export function mergeSyncTrafficLabel(a: string, b: string): string {
  const parts = [...cleanLabel(a).split("・"), ...cleanLabel(b).split("・")];
  const unique = [...new Set(parts)];
  const substantive = unique.filter((part) => !CHECK_LABELS.has(part));
  // 送信・受信など中身のある通信が混ざったら、確認だけの名前は落とす
  return (substantive.length > 0 ? substantive : unique).join("・");
}

/**
 * 1回の通信分を累計へ足す。日付が変わっていたら今日分として0から数え直す。
 * 直前の通信から間隔が空いていれば「前回分」をこの通信分で置き換え、
 * 近ければ同じまとまりとして合算する。
 */
export function applySyncTraffic(
  state: SyncTrafficState,
  sentBytes: number,
  receivedBytes: number,
  now: Date,
  label: string = "同期",
): SyncTrafficState {
  const sent = nonNegativeNumber(sentBytes);
  const received = nonNegativeNumber(receivedBytes);
  const base =
    state.date === syncTrafficDateKey(now) ? state : emptySyncTraffic(now);
  const nowMs = now.getTime();
  const sameBurst =
    base.lastAt > 0 && nowMs - base.lastAt <= SYNC_TRAFFIC_BURST_GAP_MS;
  const clean = cleanLabel(label);
  const prevHistory = Array.isArray(base.history) ? base.history : [];
  const history =
    sameBurst && prevHistory.length > 0
      ? [
          {
            ...prevHistory[0],
            sentBytes: prevHistory[0].sentBytes + sent,
            receivedBytes: prevHistory[0].receivedBytes + received,
            label: mergeSyncTrafficLabel(prevHistory[0].label, clean),
          },
          ...prevHistory.slice(1),
        ]
      : [
          { at: nowMs, sentBytes: sent, receivedBytes: received, label: clean },
          ...prevHistory,
        ].slice(0, SYNC_TRAFFIC_HISTORY_LIMIT);
  return {
    date: base.date,
    sentBytes: base.sentBytes + sent,
    receivedBytes: base.receivedBytes + received,
    lastSentBytes: sameBurst ? base.lastSentBytes + sent : sent,
    lastReceivedBytes: sameBurst
      ? base.lastReceivedBytes + received
      : received,
    lastAt: nowMs,
    history,
  };
}

/** B / KB / MB を自動で切り替え、小数1桁まで（B は整数） */
export function formatSyncBytes(bytes: number): string {
  const value = nonNegativeNumber(bytes);
  if (value < 1024) return `${Math.round(value)}B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)}KB`;
  return `${(value / (1024 * 1024)).toFixed(1)}MB`;
}

export function utf8ByteLength(text: string): number {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length;
  }
}

// ---------------------------------------------------------------------------
// 端末内の保持と購読（同期パネル表示用）
// ---------------------------------------------------------------------------

let cached: SyncTrafficState | null = null;
const listeners = new Set<() => void>();

function readStored(now: Date): SyncTrafficState {
  try {
    return parseSyncTraffic(
      localStorage.getItem(SYNC_TRAFFIC_STORAGE_KEY),
      now,
    );
  } catch {
    return emptySyncTraffic(now);
  }
}

/** 今日の累計。日付が変わっていたら0として返す */
export function getSyncTraffic(now: Date = new Date()): SyncTrafficState {
  if (!cached) cached = readStored(now);
  if (cached.date !== syncTrafficDateKey(now)) {
    cached = emptySyncTraffic(now);
  }
  return cached;
}

export function subscribeSyncTraffic(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 計測結果を累計へ足す。失敗しても同期は止めない */
export function recordSyncTraffic(
  sentBytes: number,
  receivedBytes: number,
  now: Date = new Date(),
  label: string = "同期",
): void {
  try {
    // 別タブ・別画面で増えた分を取りこぼさないよう、保存済みと比べて大きい方を土台にする
    const stored = readStored(now);
    const current = getSyncTraffic(now);
    const base =
      stored.sentBytes + stored.receivedBytes >=
      current.sentBytes + current.receivedBytes
        ? stored
        : current;
    cached = applySyncTraffic(base, sentBytes, receivedBytes, now, label);
    try {
      localStorage.setItem(SYNC_TRAFFIC_STORAGE_KEY, JSON.stringify(cached));
    } catch {}
    for (const listener of listeners) {
      try {
        listener();
      } catch {}
    }
  } catch {}
}

/**
 * 同期経路専用の fetch。送信本文のバイト数と、受信本文のバイト数を数える。
 * 受信は複製（clone）を読んで数えるので、呼び出し側の読み取りはそのまま。
 * 計測に失敗しても通信自体は止めない。
 */
export async function syncFetch(
  input: string,
  init?: RequestInit,
  label: string = "同期",
): Promise<Response> {
  let sentBytes = 0;
  try {
    if (typeof init?.body === "string") {
      sentBytes = utf8ByteLength(init.body);
    } else if (init?.body instanceof ArrayBuffer) {
      sentBytes = init.body.byteLength;
    } else if (ArrayBuffer.isView(init?.body)) {
      // gzip 圧縮した送信本文（Uint8Array）は圧縮後の量を数える
      sentBytes = init.body.byteLength;
    }
  } catch {}
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch (err) {
    recordSyncTraffic(sentBytes, 0, new Date(), label);
    throw err;
  }
  try {
    const clone =
      typeof res.clone === "function" ? res.clone() : null;
    if (clone && typeof clone.arrayBuffer === "function") {
      // 受信本文の実バイト数（圧縮応答なら圧縮後の量）を数える
      void clone
        .arrayBuffer()
        .then((buf) =>
          recordSyncTraffic(sentBytes, buf.byteLength, new Date(), label),
        )
        .catch(() => recordSyncTraffic(sentBytes, 0, new Date(), label));
    } else if (clone && typeof clone.text === "function") {
      void clone
        .text()
        .then((text) =>
          recordSyncTraffic(sentBytes, utf8ByteLength(text), new Date(), label),
        )
        .catch(() => recordSyncTraffic(sentBytes, 0, new Date(), label));
    } else {
      recordSyncTraffic(sentBytes, 0, new Date(), label);
    }
  } catch {
    recordSyncTraffic(sentBytes, 0, new Date(), label);
  }
  return res;
}
