/**
 * Cloudflare 同期（v135）: Gist の代わりに、自前 Worker（/api/sync/*）+ KV へ
 * 同じファイル一式を運ぶ「運び屋」。データ形式・合体・差分判定は
 * githubGistSync.ts の既存部品をそのまま使う。
 *
 * Gist との違い:
 * - 送信は「変わったファイル全部 + manifest」を 1 リクエストに束ねる
 * （Gist のような 1 リクエスト約2秒の固定費が無い）。
 * - 競合チェックはサーバー側でも行う（baseUpdatedAt が実物と食い違えば 409）。
 * - muse_patrol.json も通常ファイルとしてここに置く（v136 で統一）。
 *   巡回のMuseは巡回専用の合言葉で直接読み書きする（書き込みは
 *   巡回ファイルだけに制限され、上書き直前の版は Worker が控えに残す）。
 */

import {
  GistBackupPayload,
  GistManifest,
  GistTimingFn,
  PROBLEMS_PER_FILE,
  MANIFEST_FILE_NAME,
  DELETED_IDS_FILE_NAME,
  MUSE_PATROL_FILE_NAME,
  buildMultiFileGistFiles,
  planGistFileUpload,
  planLightPullDownloads,
  computeGistFileContentHash,
  computeGistFileContentToken,
  assembleMultiFileGist,
  isProblemMarksPartFilename,
  isCorrectionRecordsPartFilename,
  SINGLE_EXERCISE_SESSION_FILE_NAME,
  SINGLE_EXERCISE_RESERVATIONS_FILE_NAME,
  AGENT_INBOX_FILE_NAME,
  AGENT_TASKS_FILE_NAME,
  safeJsonParse,
} from "./githubGistSync";
import { syncFetch } from "./syncTraffic";
import {
  mergeMusePatrolDocs,
  musePatrolDocsEqual,
  sanitizeMusePatrolDoc,
  type MusePatrolDoc,
} from "./musePatrol";
import {
  mergeAgentInboxDocs,
  sanitizeAgentInboxDoc,
  type AgentInboxDoc,
} from "./agentInbox";

// ---------------------------------------------------------------------------
// 設定の保存（端末ローカル。合言葉はアプリ内にのみ置く）
// ---------------------------------------------------------------------------

export const CF_SYNC_KEY_STORAGE_KEY = "science_cf_sync_key";
export const SYNC_BACKEND_STORAGE_KEY = "science_sync_backend";
const CF_FILE_HASHES_STORAGE_KEY = "science_cf_file_hashes";
const CF_FILE_TOKENS_STORAGE_KEY = "science_cf_file_tokens";

export type SyncBackend = "gist" | "cloudflare";

export function getSyncBackend(): SyncBackend {
  try {
    const stored = localStorage.getItem(SYNC_BACKEND_STORAGE_KEY);
    if (stored === "cloudflare" || stored === "gist") return stored;
    // v414: 未設定の端末でCloudflareの合言葉が入っているならCloudflareが本線。
    // 未設定=Gist扱いのままだと、写真用トークンの貼り直しをきっかけに
    // 全データがGistへ自動送信されてしまう。
    return localStorage.getItem(CF_SYNC_KEY_STORAGE_KEY) ? "cloudflare" : "gist";
  } catch {
    return "gist";
  }
}

export function setSyncBackend(backend: SyncBackend): void {
  try {
    localStorage.setItem(SYNC_BACKEND_STORAGE_KEY, backend);
  } catch {}
}

export function getStoredCfSyncKey(): string | null {
  try {
    return localStorage.getItem(CF_SYNC_KEY_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredCfSyncKey(key: string): void {
  try {
    localStorage.setItem(CF_SYNC_KEY_STORAGE_KEY, key);
  } catch {}
}

export function clearStoredCfSyncKey(): void {
  try {
    localStorage.removeItem(CF_SYNC_KEY_STORAGE_KEY);
  } catch {}
}

function getCfFileHashes(): Record<string, string> | null {
  try {
    const raw = localStorage.getItem(CF_FILE_HASHES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function setCfFileHashes(hashes: Record<string, string>): void {
  try {
    localStorage.setItem(CF_FILE_HASHES_STORAGE_KEY, JSON.stringify(hashes));
  } catch {}
}

export function clearCfFileHashes(): void {
  try {
    localStorage.removeItem(CF_FILE_HASHES_STORAGE_KEY);
  } catch {}
}

function getCfFileTokens(): Record<string, string> | null {
  try {
    const raw = localStorage.getItem(CF_FILE_TOKENS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function setCfFileTokens(tokens: Record<string, string>): void {
  try {
    localStorage.setItem(CF_FILE_TOKENS_STORAGE_KEY, JSON.stringify(tokens));
  } catch {}
}

// ---------------------------------------------------------------------------
// Worker 受け口への通信
// ---------------------------------------------------------------------------

export class CfSyncError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * 同期先 Worker の宛先（v62 理科用）。
 * 理科の箱は GitHub Pages 配信で Worker と同一オリジンではないため、
 * 相対パス "/api/sync" では届かない。理科用 Worker
 * （science-box-sync、数学の Worker/KV とは別）の URL を端末ごとに
 * 設定して使う。未設定なら通信せず、未設定であることを明示して止める
 * （届かない宛先へ送って同期済みと誤認しないため）。
 */
export const CF_SYNC_API_BASE_STORAGE_KEY = "science_cf_sync_api_base";

/** 入力を "https://…/api/sync" の形へそろえる。使えない入力は空文字 */
export function normalizeCfSyncApiBase(raw: string | null | undefined): string {
  const text = (raw || "").trim().replace(/\/+$/, "");
  if (!text) return "";
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return "";
  const path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/api/sync")) return `${url.origin}${path}`;
  if (path === "" || path === "/") return `${url.origin}/api/sync`;
  return "";
}

export function getStoredCfSyncApiBase(): string {
  try {
    const stored = normalizeCfSyncApiBase(
      localStorage.getItem(CF_SYNC_API_BASE_STORAGE_KEY),
    );
    if (stored) return stored;
  } catch {}
  // Worker と同一オリジンで配信されている場合（workers.dev / localhost）と
  // ブラウザ外（テスト）では従来の相対パスが正しい。GitHub Pages では
  // 相対パスは届かないため、未設定として明示して止める。
  try {
    const host = globalThis.location?.hostname || "";
    if (!host || host === "localhost" || host === "127.0.0.1" || host.endsWith(".workers.dev")) {
      return "/api/sync";
    }
  } catch {}
  return "";
}

export function setStoredCfSyncApiBase(raw: string): string {
  const normalized = normalizeCfSyncApiBase(raw);
  try {
    if (normalized) localStorage.setItem(CF_SYNC_API_BASE_STORAGE_KEY, normalized);
    else localStorage.removeItem(CF_SYNC_API_BASE_STORAGE_KEY);
  } catch {}
  return normalized;
}

/** 通知API（/api/push/*）用のオリジン。同期先未設定なら空文字 */
export function getCfSyncOrigin(): string {
  const base = getStoredCfSyncApiBase();
  if (!base) return "";
  if (base.startsWith("/")) return "";
  return new URL(base).origin;
}
/** 同期プロトコル版（v396〜）。サーバーが旧版書き込みを拒否する */
export const CF_SYNC_PROTOCOL_VERSION = 3;
const CF_REVISION_STORAGE_KEY = "science_cf_revision";
export function getStoredCfRevision(): number | null {
  try {
    const v = Number(localStorage.getItem(CF_REVISION_STORAGE_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch { return null; }
}
export function setStoredCfRevision(revision: number | undefined): void {
  if (typeof revision !== "number") return;
  try { localStorage.setItem(CF_REVISION_STORAGE_KEY, String(revision)); } catch {}
}

/**
 * 通信の時間切れ（v236）。時間切れが無いと、アプリを裏に回した時などに
 * 返事の来ない通信が残り、「同期中」のまま自己回復も自動確認も
 * 二度と走らなくなる（未同期ありが残り続けた実機報告への対策）。
 * 送信は大きな一括送信（分割切り替え時の全量）があり得るため長めに取る。
 */
export function cfFetchTimeoutMs(path: string): number {
  if (path === "/push") return 180_000;
  if (path === "/files" || path === "/check") return 90_000;
  return 20_000;
}

/**
 * 同期エラーの文言（v304）。以前は 503 を一律「合言葉が未登録」と表示して
 * いたため、一時的な応答不良でも登録が消えたように見えた。Worker の応答
 * 本文（error: "not_configured"）で本当の未登録と一時的失敗を分ける。
 */
export function cfErrorMessage(status: number, data: any): string {
  const code = typeof data?.error === "string" ? data.error : "";
  if (status === 401) return "Cloudflareの合言葉が違います";
  if (status === 403)
    return "この合言葉では書き込みできません（読み取り専用）";
  if (status === 409) return "クラウド側に新しい更新があります";
  if (status === 426) return "アプリの版が古いため送信を止めました。画面を再読み込みしてください";
  if (status === 422 && code === "missing_server_problems")
    return `この端末に無い問題がクラウドに${typeof data?.missingCount === "number" ? data.missingCount : ""}問あるため、消さないよう送信を止めました。先に受信してください`;
  if (status === 422) return "取り込み済みの印と問題本体が揃わないため送信を止めました";
  if (status === 503 && code === "not_configured")
    return "サーバー側に合言葉が未登録です（Cloudflareの画面で登録が必要です）";
  if (status === 429)
    return "一時的に繋がりませんでした（書き込み枠の上限の可能性があります。HTTP 429）。少し待って再試行してください";
  if (status === 503 || status >= 500)
    return `一時的に繋がりませんでした（HTTP ${status}）。少し待って再試行してください`;
  return `Cloudflare同期エラー (HTTP ${status})`;
}

// ---------------------------------------------------------------------------
// gzip 圧縮（v274）
// ---------------------------------------------------------------------------
// ブラウザはリクエスト本文を自動圧縮しないため、大きい送信は
// CompressionStream（iOS 16.4+）で圧縮して Content-Encoding: gzip で送り、
// Worker 側で解凍する。使えない環境・小さい本文は無圧縮のまま。
// 受信は、対応できる端末だけ X-Accept-Gzip-Body を付け、Worker が
// X-Content-Encoding: gzip の生バイト列で返したものをこちらで解凍する
// （Content-Encoding だとブラウザが勝手に解凍して、通信量計測が
// 圧縮後の量を数えられないため）。旧版端末・巡回キー経由の読み書きは
// この印を付けないので、従来通り無圧縮で通る。

/** これより小さい本文は圧縮しない（圧縮の固定費と釣り合わない） */
export const CF_GZIP_MIN_BYTES = 4096;

export function cfGzipSupported(): boolean {
  return (
    typeof CompressionStream !== "undefined" &&
    typeof DecompressionStream !== "undefined"
  );
}

/** 文字列を gzip 圧縮する。使えない・失敗した時は null（無圧縮へ倒す） */
export async function gzipText(text: string): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([text])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/** gzip バイト列を文字列へ戻す。失敗したら例外（呼び出し側で扱う） */
export async function gunzipToText(bytes: ArrayBuffer): Promise<string> {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}

/**
 * 直通取り込みのお返し送信を止める（v274）。
 * 巡回ファイルを取り込んで合体した結果がクラウド実物と中身まで同じなら、
 * 「この端末はその中身をクラウドと共有済み」としてファイルの印を記録し、
 * 次の送信計画で巡回ファイルを省略させる。合体で端末側の未送信分が
 * 混ざった（＝クラウドと違う）場合は記録しないので、その分は送れる。
 * 記録したかどうかを返す。
 */
export function markCfPatrolFileAsSynced(
  merged: MusePatrolDoc | null,
  cloudDoc: MusePatrolDoc | null,
): boolean {
  if (!merged || !cloudDoc) return false;
  if (!musePatrolDocsEqual(merged, cloudDoc)) return false;
  try {
    const content = JSON.stringify(merged);
    const hashes = { ...(getCfFileHashes() || {}) };
    hashes[MUSE_PATROL_FILE_NAME] = computeGistFileContentHash(content);
    setCfFileHashes(hashes);
    const tokens = { ...(getCfFileTokens() || {}) };
    tokens[MUSE_PATROL_FILE_NAME] = computeGistFileContentToken(content);
    setCfFileTokens(tokens);
    return true;
  } catch {
    return false;
  }
}

/** 提案受け口（agent_inbox.json）の直通取り込みでもお返し送信を止める（v368〜） */
export function markCfAgentInboxFileAsSynced(
  merged: AgentInboxDoc | null,
  cloudDoc: AgentInboxDoc | null,
): boolean {
  if (!merged || !cloudDoc) return false;
  const sig = (d: AgentInboxDoc) =>
    JSON.stringify([d.proposals, d.prunedProposalIds]);
  if (sig(merged) !== sig(cloudDoc)) return false;
  try {
    const content = JSON.stringify(merged);
    const hashes = { ...(getCfFileHashes() || {}) };
    hashes[AGENT_INBOX_FILE_NAME] = computeGistFileContentHash(content);
    setCfFileHashes(hashes);
    const tokens = { ...(getCfFileTokens() || {}) };
    tokens[AGENT_INBOX_FILE_NAME] = computeGistFileContentToken(content);
    setCfFileTokens(tokens);
    return true;
  } catch {
    return false;
  }
}

async function cfFetch(
  key: string,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<any> {
  let res: Response;
  const bodyText =
    init?.body !== undefined ? JSON.stringify(init.body) : undefined;
  // 大きい送信本文は gzip 圧縮する（v274）。圧縮できなければ無圧縮のまま。
  // 通信量計測は実際に送るバイト列（圧縮後）を数える。
  let requestBody: string | Uint8Array | undefined = bodyText;
  let requestGzipped = false;
  if (bodyText !== undefined && bodyText.length >= CF_GZIP_MIN_BYTES) {
    const compressed = await gzipText(bodyText);
    if (compressed && compressed.byteLength < bodyText.length) {
      requestBody = compressed;
      requestGzipped = true;
    }
  }
  const requestBytes =
    requestBody === undefined
      ? 0
      : typeof requestBody === "string"
        ? requestBody.length
        : requestBody.byteLength;
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutMs = cfFetchTimeoutMs(path);
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  try {
    const trafficLabel =
      path === "/push"
        ? "送信"
        : path === "/files"
          ? "受信"
          : path === "/patrol-meta"
            ? "巡回確認"
            : path === "/check"
              ? "点検"
              : "確認";
    const apiBase = getStoredCfSyncApiBase();
    if (!apiBase) {
      throw new CfSyncError(
        0,
        "同期先URLが未設定です（理科用WorkerのURLを同期設定に入れてください）",
      );
    }
    res = await syncFetch(
      `${apiBase}${path}`,
      {
      signal: controller?.signal,
      method: init?.method || "GET",
      headers: {
        Authorization: `Bearer ${key.trim()}`,
        ...(init?.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
        ...(requestGzipped ? { "Content-Encoding": "gzip" } : {}),
        // 受信側の圧縮対応を伝える印（対応端末だけが付ける）
        ...(cfGzipSupported() ? { "X-Accept-Gzip-Body": "1" } : {}),
      },
      body: requestBody as BodyInit | undefined,
      cache: "no-store",
      // 書いてすぐアプリを閉じても小さい送信が届くようにする（v231）。
      // keepalive は本文64KBまでが上限のため、大きい送信には付けない
      // （付けると送信自体が失敗する環境がある）。通常の表示中送信にも
      // 付けず、ページを隠す時の flush だけに限定する。
      keepalive:
        requestBody !== undefined &&
        requestBytes < 60_000 &&
        typeof document !== "undefined" &&
        document.visibilityState === "hidden",
      },
      trafficLabel,
    );
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new CfSyncError(
        0,
        `Cloudflare同期が時間切れになりました（${Math.round(timeoutMs / 1000)}秒）。次の自動同期で再試行します`,
      );
    }
    throw new CfSyncError(
      0,
      `Cloudflare同期への通信に失敗しました: ${err?.message || err}`,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
  // 圧縮応答（v274）: Worker が X-Content-Encoding: gzip で返した生バイト列を
  // ここで解凍する。計測側は圧縮後のバイト数を数えている。
  let data: any;
  if ((res.headers?.get?.("x-content-encoding") || "").includes("gzip")) {
    try {
      data = JSON.parse(await gunzipToText(await res.arrayBuffer()));
    } catch {
      throw new CfSyncError(0, "Cloudflare同期の応答を解凍できませんでした");
    }
  } else {
    try {
      data = await res.json();
    } catch {
      // 非JSON応答を {} に握りつぶすと、公衆Wi-Fiのログイン画面や
      // プロキシの中間応答（HTTP 200のHTML等）を同期成功と誤認し、
      // 未送信の変更が「同期済み」記録に埋もれて二度と送られなくなる
      // （v379）。読めない応答は成功にせず、同期エラーとして表面化させる。
      // HTTPエラー時はステータス由来の文言を保つ。
      if (res.ok) {
        throw new CfSyncError(
          0,
          "Cloudflare同期の応答が読めませんでした（ネットワークの中間ページ等の可能性があります）。少し待って再試行してください",
        );
      }
      throw new CfSyncError(res.status, cfErrorMessage(res.status, {}));
    }
  }
  if (!res.ok) {
    throw new CfSyncError(res.status, cfErrorMessage(res.status, data));
  }
  return data;
}

export interface CfMeta {
  exists: boolean;
  revision?: number;
  protocolVersion?: number;
  updatedAt?: string;
  totalParts?: number;
  totalProblems?: number;
  files: string[];
}

export async function fetchCfMeta(key: string): Promise<CfMeta> {
  const data = await cfFetch(key, "/meta");
  return {
    exists: !!data?.exists,
    revision: typeof data?.revision === "number" ? data.revision : undefined,
    protocolVersion: typeof data?.protocolVersion === "number" ? data.protocolVersion : undefined,
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : undefined,
    totalParts:
      typeof data?.totalParts === "number" ? data.totalParts : undefined,
    totalProblems:
      typeof data?.totalProblems === "number" ? data.totalProblems : undefined,
    files: Array.isArray(data?.files)
      ? data.files.filter((f: any) => typeof f === "string")
      : [],
  };
}

export interface CfPatrolMeta {
  exists: boolean;
  hash?: string;
  size?: number;
  /** 提案受け口（agent_inbox.json）の印（v368〜。旧Workerでは未設定） */
  agentInbox?: { exists: boolean; hash?: string; size?: number };
}

/**
 * Museからのものだけ直通: 巡回ファイルの印だけを確認する軽い口。
 * 本文は含まないので、定期確認しても通信量はほぼゼロ。
 */
export async function fetchCfPatrolMeta(key: string): Promise<CfPatrolMeta> {
  const data = await cfFetch(key, "/patrol-meta");
  const ai = data?.agentInbox;
  return {
    exists: !!data?.exists,
    hash: typeof data?.hash === "string" ? data.hash : undefined,
    size: typeof data?.size === "number" ? data.size : undefined,
    ...(ai && typeof ai === "object"
      ? {
          agentInbox: {
            exists: !!ai.exists,
            hash: typeof ai.hash === "string" ? ai.hash : undefined,
            size: typeof ai.size === "number" ? ai.size : undefined,
          },
        }
      : {}),
  };
}

/** 巡回ファイル1本だけを取得する（直通取り込み用）。無ければ null */
export async function fetchCfPatrolFile(key: string): Promise<string | null> {
  const { files } = await requestCfFiles(key, [MUSE_PATROL_FILE_NAME]);
  return files[MUSE_PATROL_FILE_NAME] ?? null;
}

/** 提案受け口1本だけを取得する（直通取り込み用 v368〜）。無ければ null */
export async function fetchCfAgentInboxFile(key: string): Promise<string | null> {
  const { files } = await requestCfFiles(key, [AGENT_INBOX_FILE_NAME]);
  return files[AGENT_INBOX_FILE_NAME] ?? null;
}

/**
 * ファイル取得（v379で応答の updatedAt も返すよう変更）。
 * 受信側が「meta取得→manifest取得→本文取得」の間に別端末の送信が
 * 割り込んで世代がずれたことを検出できるようにするため。
 * updatedAts はリクエスト（チャンク）ごとの応答 updatedAt の一覧。
 */
async function requestCfFiles(
  key: string,
  names: string[],
): Promise<{
  files: Record<string, string | null>;
  updatedAts: (string | null)[];
}> {
  const out: Record<string, string | null> = {};
  const updatedAts: (string | null)[] = [];
  // 1リクエスト最大40ファイル。並列に最大3リクエストまで。
  const chunks: string[][] = [];
  for (let i = 0; i < names.length; i += 20)
    chunks.push(names.slice(i, i + 20));
  let idx = 0;
  const workers = Array.from(
    { length: Math.min(3, Math.max(1, chunks.length)) },
    async () => {
      while (idx < chunks.length) {
        const chunk = chunks[idx++];
        const data = await cfFetch(key, "/files", {
          method: "POST",
          body: { names: chunk },
        });
        updatedAts.push(
          typeof data?.updatedAt === "string" ? data.updatedAt : null,
        );
        const files = data?.files || {};
        for (const name of chunk) {
          out[name] = typeof files[name] === "string" ? files[name] : null;
        }
      }
    },
  );
  await Promise.all(workers);
  return { files: out, updatedAts };
}

async function pushCfFiles(
  key: string,
  baseUpdatedAt: string | null,
  files: Record<string, string | null>,
  force?: boolean,
): Promise<{
  updatedAt: string;
  totalParts: number;
  writtenCount?: number;
  skippedCount?: number;
  revision?: number;
  patchedNames: string[];
}> {
  const data = await cfFetch(key, "/push", {
    method: "POST",
    // 強制送信は Worker 側で manifest の印による省略を止め、実物と
    // 比べて欠けた・食い違うファイルを書き直させる（v370）
    body: { baseUpdatedAt, files, batch: true, protocolVersion: CF_SYNC_PROTOCOL_VERSION, ...(getStoredCfRevision() !== null ? { baseRevision: getStoredCfRevision() } : {}), ...(force ? { force: true } : {}) },
  });
  // 成功の印（ok）と更新時刻が揃った応答だけを送信成功と認める（v379）。
  // 欠けた応答を端末時刻で補って成功扱いにすると、サーバーに保存されて
  // いない変更が「同期済み」記録に埋もれて二度と送られなくなる。
  if (data?.ok !== true || typeof data?.updatedAt !== "string") {
    throw new CfSyncError(
      0,
      "Cloudflare同期の送信結果が確認できませんでした。少し待って再試行してください",
    );
  }
  return {
    updatedAt: data.updatedAt,
    totalParts: typeof data?.totalParts === "number" ? data.totalParts : 1,
    // v319: サーバー側で同一内容として書き込みを省略した本数（旧Workerは返さない）
    writtenCount:
      typeof data?.writtenCount === "number" ? data.writtenCount : undefined,
    skippedCount:
      typeof data?.skippedCount === "number" ? data.skippedCount : undefined,
    revision: typeof data?.revision === "number" ? data.revision : undefined,
    // サーバー側で差し替えられたファイル（墓標除去・競合退避、v406）。
    // 旧Workerは返さないので、その場合は空として従来通り。
    patchedNames: Array.isArray(data?.patchedNames)
      ? data.patchedNames.filter((n: unknown) => typeof n === "string")
      : [],
  };
}

// ---------------------------------------------------------------------------
// ファイル一式の組み立て
// ---------------------------------------------------------------------------

/**
 * 送信・受信用のファイル一式。Gist と同じ buildMultiFileGistFiles を
 * そのまま使う（巡回ファイルも含む全ファイルが対象）。
 */
export function buildCloudflareFiles(
  payload: GistBackupPayload,
  existingFiles?: Record<string, any>,
): Record<string, { content: string } | null> {
  return buildMultiFileGistFiles(payload, existingFiles);
}

// ---------------------------------------------------------------------------
// 送信（差分・1リクエスト）
// ---------------------------------------------------------------------------

export interface CfUploadResult {
  updatedAt: string;
  totalParts: number;
  sentCount: number;
  skippedCount: number;
  /** サーバー側で同一内容としてKV書き込みを省略した本数（v319） */
  serverSkippedCount?: number;
}

/**
 * 送信前の巡回・提案受け口の合体（v393）。
 * muse_patrol.json / agent_inbox.json は Muse が直接書き足すファイルで、
 * 端末がまだ受け取っていない追加分を、端末の古い写しの丸ごと送信が
 * 上書きして消す事故が起きた（2026-12-27、解説の取り込み箱10件が消失）。
 * 送信の直前に印（patrol-meta）だけ確認し、直通取り込みで覚えた印と
 * 違う時だけ実物を取り直してIDで合体してから送る。印が同じなら
 * クラウド実物は端末が取り込み済みの版なので、本文は運ばない。
 * 取り直しに失敗したら上書きを避けるため送信自体を止める。
 */
const PATROL_DIRECT_HASH_KEY = "science_patrol_direct_hash";
const AGENT_INBOX_DIRECT_HASH_KEY = "science_agent_inbox_direct_hash";

function loadDirectHash(storageKey: string): string | null {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

async function mergeCloudPatrolAndInboxBeforeUpload(
  key: string,
  payload: GistBackupPayload,
): Promise<GistBackupPayload> {
  const meta = await fetchCfPatrolMeta(key);
  const needPatrol =
    !!meta.exists && !!meta.hash && meta.hash !== loadDirectHash(PATROL_DIRECT_HASH_KEY);
  const aiMeta = meta.agentInbox;
  const needInbox =
    !!aiMeta?.exists &&
    !!aiMeta.hash &&
    aiMeta.hash !== loadDirectHash(AGENT_INBOX_DIRECT_HASH_KEY);
  if (!needPatrol && !needInbox) return payload;

  const names: string[] = [];
  if (needPatrol) names.push(MUSE_PATROL_FILE_NAME);
  if (needInbox) names.push(AGENT_INBOX_FILE_NAME);
  const { files } = await requestCfFiles(key, names);

  let merged = payload;
  if (needPatrol) {
    const text = files[MUSE_PATROL_FILE_NAME];
    const cloudDoc = text
      ? sanitizeMusePatrolDoc(safeJsonParse<any>(text, null))
      : null;
    if (!cloudDoc) {
      throw new CfSyncError(
        0,
        "クラウドの巡回データを取り直せなかったため、Museの追加分を消さないよう送信を止めました。少し待って再試行してください",
      );
    }
    merged = {
      ...merged,
      musePatrol: mergeMusePatrolDocs(merged.musePatrol ?? null, cloudDoc),
    };
  }
  if (needInbox) {
    const text = files[AGENT_INBOX_FILE_NAME];
    const cloudDoc = text
      ? sanitizeAgentInboxDoc(safeJsonParse<any>(text, null))
      : null;
    if (!cloudDoc) {
      throw new CfSyncError(
        0,
        "クラウドの提案受け口を取り直せなかったため、Museの追加分を消さないよう送信を止めました。少し待って再試行してください",
      );
    }
    merged = {
      ...merged,
      agentInbox: mergeAgentInboxDocs(merged.agentInbox ?? null, cloudDoc),
    };
  }
  return merged;
}

export async function uploadToCloudflare(
  key: string,
  payload: GistBackupPayload,
  options: {
    meta: CfMeta;
    baseUpdatedAt: string | null;
    force?: boolean;
    onTiming?: GistTimingFn;
  },
): Promise<CfUploadResult> {
  const onTiming = options.onTiming;
  // Museが直接書き足した分を端末の古い写しで上書きしない（v393）。
  // クラウドが空の初回送信では取り直す実物が無いので省く。
  if (options.meta.exists) {
    payload = await mergeCloudPatrolAndInboxBeforeUpload(key, payload);
  }
  const buildStartedAt = performance.now();
  const existingPseudo: Record<string, any> = {};
  for (const name of options.meta.files) existingPseudo[name] = {};
  const filesObj = buildCloudflareFiles(payload, existingPseudo);

  const writeEntries = Object.entries(filesObj).filter(
    ([, v]) => v !== null,
  ) as [string, { content: string }][];
  const deleteNames = Object.entries(filesObj)
    .filter(([, v]) => v === null)
    .map(([k]) => k);

  const storedHashes = options.force ? null : getCfFileHashes();
  // KV書き込み削減（v319）: 端末側の印記録が無いと差分判定が効かず
  // ほぼ全ファイル送信に倒れていた。記録が無い時はクラウド側 manifest の
  // fileHashes（内容の印）を事前に取得して差分判定に使う。取得できない
  // 場合は従来通り安全側（全送信。サーバー側でも同一内容は省略される）。
  // 強制送信（force）は印記録を消す現行挙動のまま、ここでは取得しない。
  let fallbackTokens: Record<string, string> | null = null;
  if (
    !options.force &&
    !storedHashes &&
    options.meta.exists &&
    options.meta.files.includes(MANIFEST_FILE_NAME)
  ) {
    try {
      const { files: manifestFiles } = await requestCfFiles(key, [
        MANIFEST_FILE_NAME,
      ]);
      const manifestText = manifestFiles[MANIFEST_FILE_NAME];
      const cloudManifest = manifestText
        ? safeJsonParse<GistManifest | null>(manifestText, null)
        : null;
      if (
        cloudManifest?.fileHashes &&
        typeof cloudManifest.fileHashes === "object" &&
        !Array.isArray(cloudManifest.fileHashes) &&
        Object.keys(cloudManifest.fileHashes).length > 0
      ) {
        fallbackTokens = cloudManifest.fileHashes;
      }
    } catch {
      fallbackTokens = null;
    }
  }
  const plan = planGistFileUpload(
    writeEntries,
    storedHashes ?? (fallbackTokens ? {} : null),
    storedHashes ? getCfFileTokens() : fallbackTokens
  );
  // 送信が毎回大きい時の切り分け用に、大きい順の上位だけ名前を残す
  const largestSent = [...plan.toSend]
    .sort((a, b) => b[1].content.length - a[1].content.length)
    .slice(0, 8)
    .map(([name, f]) => `${name} ${Math.round(f.content.length / 1024)}KB`)
    .join("、");
  onTiming?.(
    "組み立て＋印計算",
    performance.now() - buildStartedAt,
    `送信${plan.toSend.length}本／省略${plan.skipped.length}本` +
      (largestSent ? `（大きい順: ${largestSent}）` : ""),
  );

  const totalParts = Math.max(
    1,
    Math.ceil((payload.problems || []).length / PROBLEMS_PER_FILE),
  );

  // 送るものが manifest だけで消すものも無ければ、リクエスト自体を省く
  // （変更なしプッシュ。manifest の差分は exportedAt だけで、中身は同一）
  const nonManifestSend = plan.toSend.filter(([n]) => n !== MANIFEST_FILE_NAME);
  if (nonManifestSend.length === 0 && deleteNames.length === 0) {
    return {
      updatedAt: options.meta.updatedAt || new Date().toISOString(),
      totalParts: options.meta.totalParts || totalParts,
      sentCount: 0,
      skippedCount: plan.skipped.length,
    };
  }

  const body: Record<string, string | null> = {};
  for (const [name, file] of plan.toSend) body[name] = file.content;
  for (const name of deleteNames) body[name] = null;

  const sendStartedAt = performance.now();
  const result = await pushCfFiles(
    key,
    options.baseUpdatedAt,
    body,
    options.force,
  );
  setStoredCfRevision(result.revision);
  const totalChars = plan.toSend.reduce(
    (sum, [, f]) => sum + f.content.length,
    0,
  );
  onTiming?.(
    "まとめ送信",
    performance.now() - sendStartedAt,
    `${plan.toSend.length}本 ${(totalChars / 1048576).toFixed(2)}MB` +
      (result.skippedCount
        ? `（サーバーで省略${result.skippedCount}本）`
        : ""),
  );

  // 送れたファイルの印を記録する（次回は差分になる）。
  // manifest照合で省略できた分も、クラウドと中身が同じと確認済みなので
  // 印を記録して次回から通常の差分判定に乗せる（v319）。
  const hashes = {
    ...(storedHashes || (fallbackTokens ? plan.hashes : {})),
  };
  for (const [name] of plan.toSend) {
    if (plan.hashes[name]) hashes[name] = plan.hashes[name];
  }
  for (const name of deleteNames) delete hashes[name];
  // サーバー側で差し替えられたファイルは、端末が送った中身とクラウド実物が
  // 違う。印記録を残すと「同期済み」と誤認して次回差分送信で省略され、
  // manifestと実物が食い違って全端末の受信が止まる（2026-12-27 監査指摘1）。
  // 印を消して次回送信で送り直させる（サーバーが再び差し替えて修理する）。
  for (const name of result.patchedNames) delete hashes[name];
  setCfFileHashes(hashes);
  try {
    const manifestEntry = filesObj[MANIFEST_FILE_NAME];
    if (manifestEntry) {
      const manifest = safeJsonParse<GistManifest | null>(
        manifestEntry.content,
        null,
      );
      if (manifest?.fileHashes) {
        const tokens = { ...manifest.fileHashes };
        for (const name of result.patchedNames) delete tokens[name];
        setCfFileTokens(tokens);
      }
    }
  } catch {}

  return {
    updatedAt: result.updatedAt,
    totalParts: result.totalParts,
    sentCount: plan.toSend.length,
    skippedCount: plan.skipped.length,
    serverSkippedCount: result.skippedCount,
  };
}

// ---------------------------------------------------------------------------
// 受信（manifest の印で差分ダウンロード）
// ---------------------------------------------------------------------------

export interface CfFetchResult {
  payload: GistBackupPayload;
  updatedAt: string;
  totalParts: number;
  downloadedFiles: string[];
  reusedFiles: string[];
}

/**
 * 受信中にクラウドの世代がずれた（別端末の送信が割り込んだ）印（v379）。
 * fetchFromCloudflare がこれを受けたら全体を1回だけ取り直す。
 */
class CfGenerationMismatchError extends Error {}

/**
 * 受信（v379で世代照合＋取り直しを追加）。
 * meta取得→manifest取得→本文取得は複数リクエストに分かれるため、その間に
 * 別端末の送信が完了すると新旧混ざった一式を取り込みかねない。各応答の
 * updatedAt が meta と一致することと、受け取った本文の印が manifest の
 * fileHashes と一致することを確かめ、ずれたら全体を1回だけ取り直す。
 * 2回目もずれたら、混ざったまま取り込まず同期エラーにする。
 */
export async function fetchFromCloudflare(
  key: string,
  localPayload: GistBackupPayload,
  onTiming?: GistTimingFn,
  options?: {
    /**
     * 自動受信用: muse_patrol.json を取り直さず端末内の写しを再利用する。
     * 巡回ファイルは約1.5MBあり、直通（usePatrolDirectPull）が印の確認で
     * 変わった時だけ取得する担当なので、自動受信側で毎回運ぶと通信量が跳ねる。
     * 手動受信では従来通り常に取り直す。
     */
    reusePatrolFromLocal?: boolean;
  },
): Promise<CfFetchResult> {
  // 世代ずれ・印不一致は最大4回まで間隔を空けて取り直す（v402）。
  // 別端末の送信が続いている間は1回の取り直しでは足りなかった。
  const MAX_ATTEMPTS = 4;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await fetchFromCloudflareOnce(key, localPayload, onTiming, options);
    } catch (err) {
      if (!(err instanceof CfGenerationMismatchError)) throw err;
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(
          "受信中にクラウド側が更新され続けているか、受信ファイルがmanifestと合わないため、受信を中止しました。少し待って再試行してください",
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
    }
  }
  throw new Error("受信を中止しました。少し待って再試行してください");
}

async function fetchFromCloudflareOnce(
  key: string,
  localPayload: GistBackupPayload,
  onTiming?: GistTimingFn,
  options?: { reusePatrolFromLocal?: boolean },
): Promise<CfFetchResult> {
  const metaStartedAt = performance.now();
  const meta = await fetchCfMeta(key);
  onTiming?.("事前確認＋meta取得", performance.now() - metaStartedAt);
  if (!meta.exists || !meta.updatedAt) {
    throw new Error(
      "Cloudflare側にまだデータがありません。先に「クラウドへ送信」を行ってください。",
    );
  }

  const { files: manifestFiles, updatedAts: manifestUpdatedAts } =
    await requestCfFiles(key, [MANIFEST_FILE_NAME]);
  if (manifestUpdatedAts.some((u) => u !== meta.updatedAt)) {
    throw new CfGenerationMismatchError(
      "manifest取得時にクラウドの世代がずれました",
    );
  }
  const manifestText = manifestFiles[MANIFEST_FILE_NAME];
  if (!manifestText)
    throw new Error("Cloudflare側のmanifestが取得できませんでした");
  const manifest = safeJsonParse<GistManifest | null>(manifestText, null);
  if (
    !manifest ||
    manifest.format !== "multi-file" ||
    !manifest.fileHashes ||
    typeof manifest.fileHashes !== "object" ||
    Array.isArray(manifest.fileHashes) ||
    Object.keys(manifest.fileHashes).length === 0 ||
    typeof manifest.totalProblems !== "number" ||
    !manifest.totalParts ||
    !manifest.parts ||
    Object.keys(manifest.parts).length !== manifest.totalParts
  ) {
    throw new Error("Cloudflare側のmanifestが想定形式ではありません");
  }
  const manifestHashes = manifest.fileHashes;

  // 端末側の現在の内容の印を用意し、再利用できるファイルを決める
  const localTokenStartedAt = performance.now();
  const localFiles = buildCloudflareFiles(localPayload);
  const localContents: Record<string, string> = {};
  const localTokens: Record<string, string> = {};
  for (const [name, f] of Object.entries(localFiles)) {
    if (f) {
      localContents[name] = f.content;
      localTokens[name] = computeGistFileContentToken(f.content);
    }
  }
  onTiming?.("端末側の印計算", performance.now() - localTokenStartedAt);

  const storedTokens = getCfFileTokens();
  let downloadNames: string[];
  let reuseNames: string[];
  const reusePatrol =
    !!options?.reusePatrolFromLocal && !!localContents[MUSE_PATROL_FILE_NAME];
  if (storedTokens) {
    const plan = planLightPullDownloads(
      manifestHashes,
      storedTokens,
      localTokens,
      // 削除の墓標は小さいので常に取り直す（Gist の軽い受信と同じ）。
      // 巡回ファイルも手動受信では常に取り直す: 巡回のMuseが直接書き換えるため、
      // manifest の印が古いままでも実物を取り逃がさない（Gist と同じ扱い）。
      // 自動受信では直通に任せて取り直さない（通信量対策、v227）。
      reusePatrol
        ? new Set([DELETED_IDS_FILE_NAME, AGENT_INBOX_FILE_NAME])
        : new Set([DELETED_IDS_FILE_NAME, MUSE_PATROL_FILE_NAME, AGENT_INBOX_FILE_NAME]),
    );
    downloadNames = plan.download;
    reuseNames = plan.reuse;
    if (reusePatrol) {
      // manifest の印と端末内の写しが食い違っていても、巡回ファイルは
      // 直通が最新化するので自動受信では運ばない
      downloadNames = downloadNames.filter((n) => n !== MUSE_PATROL_FILE_NAME);
      if (!reuseNames.includes(MUSE_PATROL_FILE_NAME)) {
        reuseNames = [...reuseNames, MUSE_PATROL_FILE_NAME];
      }
    }
  } else {
    downloadNames = Object.keys(manifestHashes);
    reuseNames = [];
    if (reusePatrol && downloadNames.includes(MUSE_PATROL_FILE_NAME)) {
      downloadNames = downloadNames.filter((n) => n !== MUSE_PATROL_FILE_NAME);
      reuseNames = [MUSE_PATROL_FILE_NAME];
    }
  }

  // 旧版端末が送信すると manifest に印の分割ファイル（v274）が載らない。
  // 実物がクラウドに残っている分は取りに行って合体させる（印やメモを
  // 消さないため）。各約6KBと小さい。
  for (const name of meta.files) {
    if (
      isProblemMarksPartFilename(name) &&
      !downloadNames.includes(name) &&
      !reuseNames.includes(name)
    ) {
      downloadNames = [...downloadNames, name];
    }
  }
  // 添削記録の分割ファイル（v278）も同じ（v290）: 旧版端末が送信すると
  // manifest に分割ファイルの印が載らず、meta.files に残った実物が
  // 受信されずに孤児化していた。残っている分は取りに行って合体させる
  // （assemble 側が旧1ファイル形式とID和集合で合体する）。
  let orphanCorrectionParts = false;
  for (const name of meta.files) {
    if (
      isCorrectionRecordsPartFilename(name) &&
      !downloadNames.includes(name) &&
      !reuseNames.includes(name)
    ) {
      downloadNames = [...downloadNames, name];
      orphanCorrectionParts = true;
    }
  }

  // 単問ファイル（v357）も旧manifestに載らないため、実物があれば拾う。
  for (const name of [SINGLE_EXERCISE_SESSION_FILE_NAME, SINGLE_EXERCISE_RESERVATIONS_FILE_NAME, AGENT_INBOX_FILE_NAME, AGENT_TASKS_FILE_NAME]) {
    if (
      meta.files.includes(name) &&
      !downloadNames.includes(name) &&
      !reuseNames.includes(name)
    ) {
      downloadNames = [...downloadNames, name];
    }
  }

  const contents: Record<string, string> = {
    [MANIFEST_FILE_NAME]: manifestText,
  };
  for (const name of reuseNames) contents[name] = localContents[name];

  const downloadStartedAt = performance.now();
  if (downloadNames.length > 0) {
    const { files: fetched, updatedAts } = await requestCfFiles(
      key,
      downloadNames,
    );
    // 世代照合（v379）: 本文取得の応答 updatedAt が meta と違えば、
    // 受信中に別端末の送信が完了している。新旧混ざった一式を
    // 取り込まず、全体の取り直しに回す。
    if (updatedAts.some((u) => u !== meta.updatedAt)) {
      throw new CfGenerationMismatchError(
        "本文取得時にクラウドの世代がずれました",
      );
    }
    for (const name of downloadNames) {
      const content = fetched[name];
      if (content === null || content === undefined) {
        throw new Error(
          `Cloudflare側のファイルが取得できませんでした: ${name}`,
        );
      }
      if (safeJsonParse<any>(content, undefined) === undefined) {
        throw new Error(
          `Cloudflare側のファイルがJSONとして読めません: ${name}`,
        );
      }
      // 印照合（v379）: 送信が途中まで書いた状態（metaは旧世代のまま
      // 実ファイルだけ新しい）でも、manifest の印と本文が食い違うことで
      // 検出できる。巡回ファイルと提案受け口は manifest を更新せず
      // 直接書き換えられるため対象外。manifest に印の無い孤児ファイルも
      // 照合相手が無いので対象外。
      const expectedToken = manifestHashes[name];
      if (
        expectedToken &&
        name !== MUSE_PATROL_FILE_NAME &&
        name !== AGENT_INBOX_FILE_NAME &&
        // 削除墓標はサーバー側で和集合合体されるため manifest の印と
        // 食い違い得る（v402）。常に取り直すファイルなので印照合から外す。
        name !== DELETED_IDS_FILE_NAME &&
        computeGistFileContentToken(content) !== expectedToken
      ) {
        throw new CfGenerationMismatchError(
          `受信ファイルの印がmanifestと合いません: ${name}`,
        );
      }
      contents[name] = content;
    }
  }
  onTiming?.(
    "変更ファイル取得",
    performance.now() - downloadStartedAt,
    `${downloadNames.length}本取得／${reuseNames.length}本再利用`,
  );

  const files: Record<string, any> = {};
  for (const [name, content] of Object.entries(contents)) {
    files[name] = { filename: name, content, truncated: false };
  }
  const payload = await assembleMultiFileGist(
    { files, updated_at: meta.updatedAt, html_url: "" },
    onTiming,
  );

  const counts = manifest.counts || ({} as GistManifest["counts"]);
  const countChecks: [string, number | undefined, number][] = [
    ["問題", manifest.totalProblems, (payload.problems || []).length],
    ["経験則ノート", counts.crossNotes, (payload.crossNotes || []).length],
    ["解法テーマ", counts.solutionThemes, (payload.solutionThemes || []).length],
    ["定石カード", counts.triggerCards, (payload.triggerCards || []).length],
    ["刷り込みメモ", counts.subconsciousMemos, (payload.subconsciousMemos || []).length],
    // 孤児の分割ファイルを拾った場合は manifest の件数より多くなり得る
    // （旧manifestは分割分を知らない）ので、その時だけ件数照合を外す
    ...(orphanCorrectionParts
      ? []
      : [["添削記録", counts.correctionRecords, (payload.correctionRecords || []).length] as [string, number | undefined, number]]),
  ];
  const mismatchMessage = formatCountMismatchMessage(countChecks);
  if (mismatchMessage) throw new Error(mismatchMessage);

  // 次回の差分送受信用に、受け取った実物の印を記録する
  setCfFileTokens(manifestHashes);
  const hashes: Record<string, string> = {};
  for (const [name, content] of Object.entries(contents)) {
    if (name !== MANIFEST_FILE_NAME)
      hashes[name] = computeGistFileContentHash(content);
  }
  if (reusePatrol) {
    // 自動受信で端末内の写しを再利用した巡回ファイルは、クラウド実物と
    // 同じとは限らない（未送信の編集が混ざっていることがある）。
    // その写しの印を「同期済み」として記録すると、未送信分が次の送信で
    // 省略されて他端末へ届かなくなる（v379）。以前の同期済み記録を
    // そのまま残し、記録が無ければ未記録のままにして次回送らせる。
    const previousHashes = getCfFileHashes();
    if (previousHashes?.[MUSE_PATROL_FILE_NAME]) {
      hashes[MUSE_PATROL_FILE_NAME] = previousHashes[MUSE_PATROL_FILE_NAME];
    } else {
      delete hashes[MUSE_PATROL_FILE_NAME];
    }
  }
  setCfFileHashes(hashes);
  setStoredCfRevision(meta.revision);

  return {
    payload,
    updatedAt: meta.updatedAt,
    totalParts: manifest.totalParts,
    downloadedFiles: [MANIFEST_FILE_NAME, ...downloadNames],
    reusedFiles: reuseNames,
  };
}

// ---------------------------------------------------------------------------
// クラウド点検・修理（v304）
// ---------------------------------------------------------------------------
// 送信が途中で止まると、manifest は新しい世代なのに一部のファイルだけ
// 古い世代が残る「新旧混在」になり、受信が件数不一致で止まる（2026-12-14）。
// 点検は Worker に実ファイルの印だけを計算させ、manifest の fileHashes と
// 比べる。本文は運ばないので通信量は小さい。
// 修理で送り直すのは「この端末の内容＝manifest なのに、クラウド実物だけ
// 食い違う」ファイルだけ。この端末の内容自体が manifest と違う分は
// 未送信の編集や別世代の可能性があるので修理対象にせず、別に知らせる
// （その場合は通常の送信・受信か強制送信でそろえる）。
// muse_patrol.json は巡回のMuseが manifest を更新せず直接書き換えるため、
// 印が食い違うのが正常。点検・修理の対象から外す。

/** 件数不一致の文言（v304）: どの件数がいくつずれているかを出す */
export function formatCountMismatchMessage(
  checks: [string, number | undefined, number][],
): string | null {
  const parts: string[] = [];
  for (const [label, expected, actual] of checks) {
    if (typeof expected === "number" && expected !== actual) {
      parts.push(`${label}: manifest ${expected}件 / 受信 ${actual}件`);
    }
  }
  if (parts.length === 0) return null;
  return `Cloudflare受信の件数がmanifestと合いません（${parts.join("、")}）。クラウドが新旧混在している可能性があります。同期画面の「クラウドを点検して直す」で確認できます`;
}

export interface CfIntegrityCheckResult {
  /** 点検したファイル数（巡回ファイルを除く） */
  checkedCount: number;
  /** クラウド実物が manifest と食い違い、この端末の内容で送り直せるファイル */
  repairableFiles: string[];
  /** この端末の内容自体が manifest と違うため修理対象にしなかったファイル */
  divergedFiles: string[];
  /** 点検の根拠にしたクラウド更新時刻（修理送信の競合チェック用） */
  baseUpdatedAt: string;
  manifestHashes: Record<string, string>;
}

/**
 * 点検の判定だけを切り出したもの（単体テスト用）。
 * cloudTokens: Worker が実物から計算した印（無ければ null）。
 */
export function planCloudRepair(
  manifestHashes: Record<string, string>,
  cloudTokens: Record<string, string | null>,
  localTokens: Record<string, string>,
): { checkedCount: number; repairableFiles: string[]; divergedFiles: string[] } {
  const repairableFiles: string[] = [];
  const divergedFiles: string[] = [];
  let checkedCount = 0;
  for (const [name, expected] of Object.entries(manifestHashes)) {
    if (name === MUSE_PATROL_FILE_NAME || name === AGENT_INBOX_FILE_NAME) continue;
    checkedCount++;
    if (cloudTokens[name] === expected) continue;
    // クラウド実物が manifest と食い違う（欠けている場合も含む）
    if (localTokens[name] === expected) repairableFiles.push(name);
    else divergedFiles.push(name);
  }
  return { checkedCount, repairableFiles, divergedFiles };
}

async function requestCfCheckTokens(
  key: string,
  names: string[],
): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const chunks: string[][] = [];
  for (let i = 0; i < names.length; i += 20)
    chunks.push(names.slice(i, i + 20));
  let idx = 0;
  const workers = Array.from(
    { length: Math.min(3, Math.max(1, chunks.length)) },
    async () => {
      while (idx < chunks.length) {
        const chunk = chunks[idx++];
        const data = await cfFetch(key, "/check", {
          method: "POST",
          body: { names: chunk },
        });
        const tokens = data?.tokens || {};
        for (const name of chunk) {
          out[name] = typeof tokens[name] === "string" ? tokens[name] : null;
        }
      }
    },
  );
  await Promise.all(workers);
  return out;
}

export async function checkCloudflareIntegrity(
  key: string,
  localPayload: GistBackupPayload,
): Promise<CfIntegrityCheckResult> {
  const meta = await fetchCfMeta(key);
  if (!meta.exists || !meta.updatedAt) {
    throw new Error(
      "Cloudflare側にまだデータがありません。先に「クラウドへ送信」を行ってください。",
    );
  }
  const { files: manifestFiles } = await requestCfFiles(key, [
    MANIFEST_FILE_NAME,
  ]);
  const manifestText = manifestFiles[MANIFEST_FILE_NAME];
  if (!manifestText)
    throw new Error(
      "Cloudflare側のmanifestが取得できませんでした。強制送信で直す必要があります",
    );
  const manifest = safeJsonParse<GistManifest | null>(manifestText, null);
  if (
    !manifest ||
    manifest.format !== "multi-file" ||
    !manifest.fileHashes ||
    typeof manifest.fileHashes !== "object" ||
    Array.isArray(manifest.fileHashes) ||
    Object.keys(manifest.fileHashes).length === 0
  ) {
    throw new Error(
      "Cloudflare側のmanifestが想定形式ではありません。強制送信で直す必要があります",
    );
  }
  const manifestHashes = manifest.fileHashes;
  const names = Object.keys(manifestHashes).filter(
    (n) => n !== MUSE_PATROL_FILE_NAME && n !== AGENT_INBOX_FILE_NAME,
  );
  const cloudTokens = await requestCfCheckTokens(key, names);

  const localFiles = buildCloudflareFiles(localPayload);
  const localTokens: Record<string, string> = {};
  for (const [name, f] of Object.entries(localFiles)) {
    if (f) localTokens[name] = computeGistFileContentToken(f.content);
  }
  const plan = planCloudRepair(manifestHashes, cloudTokens, localTokens);
  return {
    ...plan,
    baseUpdatedAt: meta.updatedAt,
    manifestHashes,
  };
}

export interface CfRepairResult {
  updatedAt: string;
  sentCount: number;
}

/**
 * 点検で見つかった食い違いファイルだけを、この端末の内容で送り直す。
 * manifest は送らない（中身は変わらないため）。競合チェックは通常送信と
 * 同じ baseUpdatedAt 方式で、点検後に別端末が送っていたら 409 で止まる。
 */
export async function repairCloudflareFiles(
  key: string,
  localPayload: GistBackupPayload,
  check: CfIntegrityCheckResult,
): Promise<CfRepairResult> {
  if (check.repairableFiles.length === 0) {
    return { updatedAt: check.baseUpdatedAt, sentCount: 0 };
  }
  const localFiles = buildCloudflareFiles(localPayload);
  const body: Record<string, string> = {};
  for (const name of check.repairableFiles) {
    const file = localFiles[name];
    if (!file) {
      throw new Error(`この端末に修理用のファイルがありません: ${name}`);
    }
    // 点検後にこの端末で編集されていたら、manifest と違う内容を
    // 送って新たな混在を作らないよう止める
    if (
      computeGistFileContentToken(file.content) !== check.manifestHashes[name]
    ) {
      throw new Error(
        "点検後にこの端末の内容が変わったため、修理を中止しました。もう一度点検してください",
      );
    }
    body[name] = file.content;
  }
  const result = await pushCfFiles(key, check.baseUpdatedAt, body);
  // 送れた分は次回の差分判定で省略できるよう印を記録する
  const hashes = { ...(getCfFileHashes() || {}) };
  for (const [name, content] of Object.entries(body)) {
    hashes[name] = computeGistFileContentHash(content);
  }
  const tokens = { ...(getCfFileTokens() || {}) };
  for (const name of Object.keys(body)) {
    tokens[name] = check.manifestHashes[name];
  }
  // サーバー側で差し替えられた分は印を消して次回送り直す（監査指摘1）
  for (const name of result.patchedNames) {
    delete hashes[name];
    delete tokens[name];
  }
  setCfFileHashes(hashes);
  setCfFileTokens(tokens);
  return { updatedAt: result.updatedAt, sentCount: Object.keys(body).length };
}

/** 差分取得（v398）: sinceRevision 以降に変わったレコードだけ受け取る */
export interface CfDeltaRecord {
  kind: string;
  id: string;
  revision: number;
  deleted: boolean;
  body: any;
}
export async function fetchCfDelta(
  key: string,
  sinceRevision: number,
): Promise<{ revision: number; records: CfDeltaRecord[]; conflictCount: number }> {
  const data = await cfFetch(key, "/delta", {
    method: "POST",
    body: { sinceRevision, protocolVersion: CF_SYNC_PROTOCOL_VERSION },
  });
  return {
    revision: typeof data?.revision === "number" ? data.revision : sinceRevision,
    records: Array.isArray(data?.records) ? data.records : [],
    conflictCount: typeof data?.conflictCount === "number" ? data.conflictCount : 0,
  };
}

/** 競合退避箱（v399確認口／v401で中身つき）: 負けた側の編集の一覧 */
export interface CfConflict {
  id: number;
  created_at: string;
  kind: string;
  record_id: string;
  loser_body: string | null;
  winner_body: string | null;
}
export async function fetchCfConflicts(key: string): Promise<CfConflict[]> {
  const data = await cfFetch(key, "/conflicts");
  return Array.isArray(data?.conflicts) ? data.conflicts : [];
}

/** 競合退避箱の解決（v401）: 戻す／捨てるの確定をサーバーへ伝える */
export async function resolveCfConflict(
  key: string,
  id: number,
  action: "restore" | "discard",
): Promise<{ revision?: number; updatedAt?: string }> {
  const data = await cfFetch(key, "/conflicts/resolve", {
    method: "POST",
    body: { id, action, protocolVersion: CF_SYNC_PROTOCOL_VERSION },
  });
  // restoreはサーバー世代を進める。端末記録へ反映しないと直後の送信が
  // 世代不一致で409になる（最終監査2）。
  if (typeof data?.revision === "number") setStoredCfRevision(data.revision);
  return {
    revision: typeof data?.revision === "number" ? data.revision : undefined,
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : undefined,
  };
}
