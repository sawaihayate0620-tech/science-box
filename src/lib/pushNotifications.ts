/**
 * Web Push 通知の端末側（v264）。
 *
 * - 許可と購読はブラウザ標準の PushManager。購読情報と通知の好みは
 *   同期 Worker（/api/push/*）へ書き込みキーで登録する。
 * - 好み（巡回／復習のオンオフ・復習時刻）は端末ローカルにも覚え、
 *   変更のたびにサーバー側の購読へ送り直す。
 * - iPhone はホーム画面に追加したウェブアプリ（standalone）でないと
 *   通知を受け取れない。Android / PC はブラウザのままでも可。
 */

import { getCfSyncOrigin, getStoredCfSyncKey } from "./cloudflareSync";

export interface NotificationPrefs {
  patrol: boolean;
  review: boolean;
  /** 復習リマインド時刻 "HH:MM"（JST）。複数選べる（v266） */
  reviewTimes: string[];
  /** 旧形式（単一時刻）。後方互換のため reviewTimes[0] を写す */
  reviewTime: string;
}

export const MAX_REVIEW_TIMES = 10;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  patrol: true,
  review: true,
  reviewTimes: ["07:30"],
  reviewTime: "07:30",
};

const PREFS_STORAGE_KEY = "science_notification_prefs";
const REVIEW_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function loadNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw);
    const fromList = Array.isArray(parsed?.reviewTimes)
      ? parsed.reviewTimes.filter(
          (t: unknown): t is string =>
            typeof t === "string" && REVIEW_TIME_RE.test(t),
        )
      : [];
    const reviewTimes = [...new Set<string>(fromList)]
      .sort()
      .slice(0, MAX_REVIEW_TIMES);
    // 旧形式（単一時刻）の設定を引き継ぐ
    if (reviewTimes.length === 0) {
      reviewTimes.push(
        typeof parsed?.reviewTime === "string" &&
          REVIEW_TIME_RE.test(parsed.reviewTime)
          ? parsed.reviewTime
          : DEFAULT_NOTIFICATION_PREFS.reviewTime,
      );
    }
    return {
      patrol: parsed?.patrol !== false,
      review: parsed?.review !== false,
      reviewTimes,
      reviewTime: reviewTimes[0],
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

/** ホーム画面から開いているか（iOS の standalone / display-mode） */
export function isStandaloneDisplay(): boolean {
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
    return (navigator as any).standalone === true;
  } catch {
    return false;
  }
}

export function isIosDevice(): boolean {
  try {
    return (
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      // iPadOS は Mac として名乗ることがある
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  } catch {
    return false;
  }
}

export type NotificationSupport =
  | "supported"
  | "needs-home-screen" // iPhone でブラウザ表示のまま
  | "unsupported";

export function notificationSupport(): NotificationSupport {
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    // iPhone のブラウザ表示では PushManager 自体が無いことがある
    if (isIosDevice() && !isStandaloneDisplay()) return "needs-home-screen";
    return "unsupported";
  }
  if (isIosDevice() && !isStandaloneDisplay()) return "needs-home-screen";
  return "supported";
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function pushApi(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const key = getStoredCfSyncKey();
  if (!key) throw new Error("同期キーが未設定です");
  const origin = getCfSyncOrigin();
  if (!origin) throw new Error("同期先URLが未設定です");
  return fetch(`${origin}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/**
 * 通知を有効化する。許可確認 → 購読 → サーバー登録まで。
 * 失敗時は理由を日本語で投げる（UI がそのまま表示する）。
 */
export async function enableNotifications(
  prefs: NotificationPrefs,
): Promise<void> {
  const support = notificationSupport();
  if (support === "needs-home-screen") {
    throw new Error(
      "iPhoneでは、ホーム画面に追加してそこから開いた時に通知を受け取れます",
    );
  }
  if (support === "unsupported") {
    throw new Error("この端末・ブラウザは通知に対応していません");
  }
  if (!getStoredCfSyncKey()) {
    throw new Error("先に同期の設定（合言葉）が必要です");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("通知が許可されませんでした");
  }
  const configRes = await pushApi("/api/push/config");
  if (!configRes.ok) throw new Error("通知の準備に失敗しました");
  const { vapidPublicKey } = await configRes.json();
  const reg = await navigator.serviceWorker.ready;
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }
  await registerSubscription(subscription, prefs);
}

/** 購読と好みをサーバーへ送る（好みの変更時もこれで送り直す） */
export async function registerSubscription(
  subscription: PushSubscription,
  prefs: NotificationPrefs,
): Promise<void> {
  const res = await pushApi("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({ subscription: subscription.toJSON(), prefs }),
  });
  if (!res.ok) throw new Error("通知の登録に失敗しました");
}

/** 好みだけをサーバーへ反映する（購読が無ければ何もしない） */
export async function syncNotificationPrefs(
  prefs: NotificationPrefs,
): Promise<void> {
  saveNotificationPrefs(prefs);
  const subscription = await getCurrentSubscription().catch(() => null);
  if (!subscription || !getStoredCfSyncKey()) return;
  await registerSubscription(subscription, prefs).catch(() => {});
}

export async function disableNotifications(): Promise<void> {
  const subscription = await getCurrentSubscription().catch(() => null);
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe().catch(() => {});
  if (getStoredCfSyncKey()) {
    await pushApi("/api/push/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
  }
}
