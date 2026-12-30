/**
 * Sentry へのエラー送信（v229）。
 * 送るのはエラーの種類・発生場所（スタック）・アプリの版・端末の種類だけ。
 * 問題文・メモ・記録・同期キー等の中身は送らない:
 * - セッションリプレイ無効、トレース無効、ユーザー情報なし
 * - beforeSend で URL クエリ・リクエスト情報・breadcrumb を落とす
 * - console / fetch / xhr の breadcrumb も取らない（URL や本文が混ざるため）
 * 初期化に失敗してもアプリは通常通り動く（try/catch で握る）。
 */
import * as Sentry from '@sentry/react';
import { APP_VERSION } from './appVersion';

// 理科専用のSentryプロジェクトが無い間は送信しない。
// 数学アプリから複製したDSNを理科側で使うと、理科のエラーが数学側の
// プロジェクトへ入ってしまうため、理科専用DSNを環境変数で渡した時だけ送る。
const SENTRY_DSN = (import.meta.env.VITE_SCIENCE_SENTRY_DSN as string | undefined)?.trim() || '';
let sentryEnabled = false;

export function initSentry(): void {
  if (!SENTRY_DSN) return;
  try {
    Sentry.init({
      dsn: SENTRY_DSN,
      release: `science-box-system@v${APP_VERSION}`,
      environment: import.meta.env.PROD ? 'production' : 'development',
      // トレース・リプレイは送らない（無料枠と個人データ対策）。
      tracesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      maxBreadcrumbs: 0,
      integrations: (defaults) =>
        defaults.filter(
          (i) =>
            !['Breadcrumbs', 'HttpContext', 'Replay', 'BrowserTracing', 'BrowserSession'].includes(
              i.name,
            ),
        ),
      beforeSend(event) {
        // URL クエリ・ヘッダー・本文・ユーザー情報を落とす。
        if (event.request) {
          const url = typeof event.request.url === 'string' ? event.request.url.split('?')[0] : undefined;
          event.request = url ? { url } : {};
        }
        delete event.user;
        delete event.breadcrumbs;
        if (event.contexts) {
          // 端末・ブラウザの種類だけ残し、それ以外（画面サイズ等も含め最小限に）は落とす。
          const { browser, os, device } = event.contexts as Record<string, unknown>;
          event.contexts = {};
          if (browser) event.contexts.browser = browser as never;
          if (os) event.contexts.os = os as never;
          if (device) event.contexts.device = device as never;
        }
        return event;
      },
    });
    sentryEnabled = true;
  } catch {
    // Sentry が使えなくてもアプリ本体は止めない。
  }
}

/** 画面エラーを Sentry に送る（ErrorBoundary から呼ぶ）。失敗しても無視。 */
export function captureAppError(error: unknown): void {
  if (!sentryEnabled) return;
  try {
    Sentry.captureException(error);
  } catch {
    // 送信失敗で画面を壊さない。
  }
}
