/**
 * Cloudflare Worker entry (v135): 静的アセット配信 + 同期用受け口。
 *
 * - /api/sync/* 以外は ASSETS バインディングへそのまま渡す（従来の配信と同一）。
 * - 同期データは KV（SYNC_KV）に「ファイル名 → 中身」の形で置く。
 *   アプリ側のデータ形式（manifest + 分割ファイル）は Gist 同期と同一で、
 *   合体・差分判定はすべてアプリ側の既存ロジックが担う。ここは運び屋に徹する。
 * - 認証は合言葉（Cloudflare のシークレット SYNC_WRITE_KEY / SYNC_READ_KEY /
 *   SYNC_PATROL_KEY）。書き込みキーは読み書き可、読み取りキーは meta / files
 *   の取得のみ可。巡回キーは読み取り全般＋ muse_patrol.json と
 *   agent_inbox.json（エージェント用提案受け口 v368〜）への書き込み
 *   だけが可（巡回のMuse専用。巡回ファイル上書き直前の版は控えに残す）。
 *   本人の問題・ノート・記録や agent_tasks.json へは書けない。
 *   どれも未登録なら受け口は 503 を返し、アプリは Gist へ戻れる。
 */

import type { DurableObjectNamespace } from "./cloudflareTypes";
import { lineRoutes } from "./lineBot";
import {
  getOrCreateVapidKeys,
  notifyPatrolUpdated,
  notifyPatrolUpdatedByHash,
  parseSubscriptionInput,
  removeSubscription,
  runReviewReminders,
  upsertSubscription,
} from "./pushNotify";
import {
  PATROL_UPDATED_SHA256_HEADER,
  SYNC_DO_NAME,
  SYNC_ROLE_HEADER,
  SyncStoreDO,
  computeSyncFileToken,
} from "./syncStoreDo";

export { SyncStoreDO, computeSyncFileToken };

export interface SyncKvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface SyncAssetsLike {
  fetch(request: Request): Promise<Response>;
}

export interface SyncWorkerEnv {
  SYNC_DO?: DurableObjectNamespace;
  SYNC_KV?: SyncKvLike;
  ASSETS?: SyncAssetsLike;
  SYNC_WRITE_KEY?: string;
  SYNC_READ_KEY?: string;
  SYNC_PATROL_KEY?: string;
  LINE_CHANNEL_SECRET?: string;
  LINE_CHANNEL_ACCESS_TOKEN?: string;
  APP_ENV?: string;
  /** 理科の箱（GitHub Pages）からの cross-origin 通信を許すオリジン（カンマ区切り） */
  ALLOWED_ORIGIN?: string;
}

const META_KEY = "__sync_meta_v1";
const FILE_PREFIX = "f:";
const PATROL_FILE_NAME = "muse_patrol.json";
const AGENT_INBOX_FILE_NAME = "agent_inbox.json";
const PATROL_WRITABLE_FILES = new Set([PATROL_FILE_NAME, AGENT_INBOX_FILE_NAME]);
const PATROL_BACKUP_PREFIX = "bak:muse_patrol:";
const PATROL_BACKUP_INDEX_KEY = "__patrol_bak_index_v1";
const PATROL_BACKUP_KEEP = 10;
const MAX_PUSH_TOTAL_CHARS = 95_000_000;
// 同時送信の直列化（v290）: 同じ isolate に届いた送信は1件ずつ処理し、
// 土台チェック→ファイル書き込み→meta更新を競合させない。別 isolate 間の
// 競合は meta 書き換え直前の再確認（409）で止める。
let syncPushQueue: Promise<unknown> = Promise.resolve();
const MAX_FILES_PER_REQUEST = 40;
const FILE_NAME_RE = /^[A-Za-z0-9._-]{1,128}$/;

interface SyncMeta {
  updatedAt: string;
  totalParts: number;
  totalProblems: number;
  files: string[];
}

function jsonResponse(status: number, obj: unknown): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * CORS（v62 理科用）。理科の箱は GitHub Pages 配信で Worker と別オリジン
 * のため、/api/* へは cross-origin で届く。許すのは ALLOWED_ORIGIN
 * （既定は理科の箱の公開オリジン）と localhost だけ。認証は従来通り
 * 合言葉で行い、CORS は認証の代わりにはしない。
 */
const DEFAULT_ALLOWED_ORIGINS = [
  "https://sawaihayate0620-tech.github.io",
];

function allowedOrigin(request: Request, env: SyncWorkerEnv): string | null {
  const origin = request.headers.get("Origin") || "";
  if (!origin) return null;
  const configured = (env.ALLOWED_ORIGIN || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const allowed = configured.length ? configured : DEFAULT_ALLOWED_ORIGINS;
  if (allowed.includes(origin)) return origin;
  try {
    const u = new URL(origin);
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return origin;
  } catch {}
  return null;
}

function withCors(request: Request, env: SyncWorkerEnv, res: Response): Response {
  const origin = allowedOrigin(request, env);
  if (!origin) return res;
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  headers.set(
    "Access-Control-Expose-Headers",
    "Content-Type, X-Content-Encoding",
  );
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function corsPreflight(request: Request, env: SyncWorkerEnv): Response | null {
  if (request.method !== "OPTIONS") return null;
  const origin = allowedOrigin(request, env);
  if (!origin) return jsonResponse(403, { error: "origin_not_allowed" });
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Authorization, Content-Type, Content-Encoding, X-Sync-Key, X-Accept-Gzip-Body",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    },
  });
}

// gzip 圧縮（v274）。大きい送信本文はアプリが Content-Encoding: gzip で
// 送ってくるので解凍してから読む。受信側は、対応端末が
// X-Accept-Gzip-Body: 1 を付けた時だけ、大きい応答を
// X-Content-Encoding: gzip の生バイト列で返す（Content-Encoding だと
// ブラウザが勝手に解凍し、アプリ側の通信量計測が圧縮後の量を数えられない）。
// 印を付けない旧版端末・巡回キー経由の読み書きは従来通り無圧縮。
const GZIP_MIN_BYTES = 4096;

async function gzipTextWorker(text: string): Promise<Uint8Array | null> {
  try {
    const stream = new Blob([text])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/** リクエスト本文を JSON として読む。gzip 送信なら解凍する。読めなければ null */
async function readJsonBody(request: Request): Promise<any> {
  try {
    if ((request.headers.get("content-encoding") || "").includes("gzip")) {
      const bytes = await request.arrayBuffer();
      const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text());
    }
    return await request.json();
  } catch {
    return null;
  }
}

/** 対応端末向けに大きい応答だけ圧縮して返す。それ以外は通常の JSON 応答 */
async function jsonResponseMaybeGzip(
  request: Request,
  status: number,
  obj: unknown,
): Promise<Response> {
  const text = JSON.stringify(obj);
  if (
    request.headers.get("x-accept-gzip-body") === "1" &&
    text.length >= GZIP_MIN_BYTES
  ) {
    const compressed = await gzipTextWorker(text);
    if (compressed && compressed.byteLength < text.length) {
      return new Response(compressed as BodyInit, {
        status,
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Content-Encoding": "gzip",
          "Cache-Control": "no-store",
        },
      });
    }
  }
  return jsonResponse(status, obj);
}

/** 並列度の上限付きで非同期処理を回す（KV 読み書きの直列待ち削減用） */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const workers = Array.from(
    { length: Math.min(limit, Math.max(1, items.length)) },
    async () => {
      while (index < items.length) {
        const item = items[index++];
        await fn(item);
      }
    },
  );
  await Promise.all(workers);
}

function keysEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type KeyRole = "write" | "read" | "patrol" | null;

function keyRole(request: Request, env: SyncWorkerEnv): KeyRole {
  const auth = request.headers.get("Authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  const presented = bearer || request.headers.get("X-Sync-Key") || "";
  if (!presented) return null;
  if (env.SYNC_WRITE_KEY && keysEqual(presented, env.SYNC_WRITE_KEY))
    return "write";
  if (env.SYNC_READ_KEY && keysEqual(presented, env.SYNC_READ_KEY))
    return "read";
  if (env.SYNC_PATROL_KEY && keysEqual(presented, env.SYNC_PATROL_KEY))
    return "patrol";
  return null;
}

/**
 * 巡回キーが巡回ファイルを上書きする直前に、現在の版を控えへ退避する。
 * 控えは索引キーで新しい順に管理し、直近 PATROL_BACKUP_KEEP 版だけ残す。
 */
async function backupPatrolBeforeOverwrite(kv: SyncKvLike): Promise<void> {
  const current = await kv.get(FILE_PREFIX + PATROL_FILE_NAME);
  if (current === null) return;
  const backupKey =
    PATROL_BACKUP_PREFIX +
    new Date().toISOString() +
    ":" +
    current.length +
    ":" +
    Math.random().toString(36).slice(2, 8);
  await kv.put(backupKey, current);
  let index: string[] = [];
  const indexText = await kv.get(PATROL_BACKUP_INDEX_KEY);
  if (indexText) {
    try {
      const parsed = JSON.parse(indexText);
      if (Array.isArray(parsed))
        index = parsed.filter((x) => typeof x === "string");
    } catch {
      index = [];
    }
  }
  index.unshift(backupKey);
  const excess = index.splice(PATROL_BACKUP_KEEP);
  for (const oldKey of excess) {
    await kv.delete(oldKey);
  }
  await kv.put(PATROL_BACKUP_INDEX_KEY, JSON.stringify(index));
}

async function readMeta(kv: SyncKvLike): Promise<SyncMeta | null> {
  const text = await kv.get(META_KEY);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    if (
      !parsed ||
      typeof parsed.updatedAt !== "string" ||
      !Array.isArray(parsed.files)
    )
      return null;
    return parsed as SyncMeta;
  } catch {
    return null;
  }
}

/**
 * 通知の受け口（/api/push/*、v264）。購読の登録・解除は書き込みキーだけ
 * （端末本人の操作）。読み取りキー・巡回キーでは登録できない。
 * 巡回キーは巡回ファイルの書き込み自体が通知のきっかけになる。
 */
export async function handlePushRequest(
  request: Request,
  env: SyncWorkerEnv,
): Promise<Response> {
  if (!env.SYNC_WRITE_KEY) {
    return jsonResponse(503, { error: "not_configured" });
  }
  if (!env.SYNC_KV) return jsonResponse(500, { error: "kv_missing" });
  if (keyRole(request, env) !== "write") {
    return jsonResponse(401, { error: "unauthorized" });
  }
  const kv = env.SYNC_KV;
  const path = new URL(request.url).pathname;
  try {
    if (path === "/api/push/config" && request.method === "GET") {
      const vapid = await getOrCreateVapidKeys(kv);
      return jsonResponse(200, { vapidPublicKey: vapid.publicKey });
    }
    if (path === "/api/push/subscribe" && request.method === "POST") {
      const body: unknown = await request.json().catch(() => null);
      const input = parseSubscriptionInput(body);
      if (!input) return jsonResponse(400, { error: "bad_subscription" });
      await upsertSubscription(kv, input);
      return jsonResponse(200, { ok: true });
    }
    if (path === "/api/push/unsubscribe" && request.method === "POST") {
      const body: any = await request.json().catch(() => null);
      if (typeof body?.endpoint !== "string") {
        return jsonResponse(400, { error: "bad_endpoint" });
      }
      await removeSubscription(kv, body.endpoint);
      return jsonResponse(200, { ok: true });
    }
    return jsonResponse(404, { error: "not_found" });
  } catch (err: any) {
    return jsonResponse(500, {
      error: "internal",
      message: String(err?.message || err),
    });
  }
}

export async function handleSyncRequest(
  request: Request,
  env: SyncWorkerEnv,
  ctx?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/sync/health") {
    return jsonResponse(200, {
      ok: true,
      configured: !!(env.SYNC_WRITE_KEY || env.SYNC_READ_KEY),
      patrolConfigured: !!env.SYNC_PATROL_KEY,
      kv: !!env.SYNC_KV,
      do: !!env.SYNC_DO,
      staging: env.APP_ENV === "staging",
    });
  }

  if (!env.SYNC_WRITE_KEY && !env.SYNC_READ_KEY && !env.SYNC_PATROL_KEY) {
    return jsonResponse(503, { error: "not_configured" });
  }
  if (!env.SYNC_DO && !env.SYNC_KV) {
    return jsonResponse(500, { error: "kv_missing" });
  }

  const role = keyRole(request, env);
  if (!role) return jsonResponse(401, { error: "unauthorized" });

  // 案A（Durable Object 単一ライター）: SYNC_DO があれば認可後に本文未解凍のまま DO へ渡す。
  // 巡回通知は DO が巡回ファイルの実更新をコミットした時（専用ヘッダ付き200）だけ発火する。
  if (env.SYNC_DO) {
    if (path === "/api/sync/push" && request.method === "POST" && role === "read") {
      return jsonResponse(403, { error: "read_only" });
    }
    try {
      const headers = new Headers(request.headers);
      headers.set(SYNC_ROLE_HEADER, role);
      headers.delete("Authorization");
      headers.delete("X-Sync-Key");
      const doReq = new Request(request, { headers });
      const stub = env.SYNC_DO.get(env.SYNC_DO.idFromName(SYNC_DO_NAME));
      const doRes = await stub.fetch(doReq);

      const patrolSha256 = doRes.headers.get(PATROL_UPDATED_SHA256_HEADER);
      if (
        role === "patrol" &&
        path === "/api/sync/push" &&
        doRes.status === 200 &&
        patrolSha256 &&
        env.SYNC_KV
      ) {
        const notify = notifyPatrolUpdatedByHash(
          env.SYNC_KV,
          patrolSha256,
        ).catch(() => {});
        if (ctx) ctx.waitUntil(notify);
        else await notify;
      }

      if (patrolSha256 !== null) {
        const clientHeaders = new Headers(doRes.headers);
        clientHeaders.delete(PATROL_UPDATED_SHA256_HEADER);
        return new Response(doRes.body, {
          status: doRes.status,
          statusText: doRes.statusText,
          headers: clientHeaders,
        });
      }
      return doRes;
    } catch (err: any) {
      return jsonResponse(500, {
        error: "internal",
        message: String(err?.message || err),
      });
    }
  }

  const kv = env.SYNC_KV!;

  try {
    // Museからのものだけ直通（v215〜）: 巡回ファイルの軽い確認口。
    // 本文は返さず、印（SHA-256）と大きさだけを返す。アプリは印が
    // 変わった時だけ /files で本文を取りに行くので、定期確認の通信量は
    // ほぼゼロに抑えられる。
    if (path === "/api/sync/patrol-meta" && request.method === "GET") {
      const fileMeta = async (name: string) => {
        const content = await kv.get(FILE_PREFIX + name);
        if (content === null) return { exists: false };
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(content),
        );
        const hash = Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        return { exists: true, hash, size: content.length };
      };
      const patrol = await fileMeta(PATROL_FILE_NAME);
      // 提案受け口（agent_inbox.json）の印も一緒に返す（v368〜）。
      // 旧版アプリはこの項目を知らないので無視するだけ。
      const agentInbox = await fileMeta(AGENT_INBOX_FILE_NAME);
      return jsonResponse(200, { ...patrol, agentInbox });
    }

    if (path === "/api/sync/meta" && request.method === "GET") {
      const meta = await readMeta(kv);
      if (!meta) return jsonResponse(200, { exists: false, files: [] });
      return jsonResponse(200, { exists: true, ...meta });
    }

    if (path === "/api/sync/files" && request.method === "POST") {
      const body: any = await readJsonBody(request);
      const names: unknown = body?.names;
      if (
        !Array.isArray(names) ||
        names.length === 0 ||
        names.length > MAX_FILES_PER_REQUEST
      ) {
        return jsonResponse(400, { error: "bad_names" });
      }
      for (const n of names) {
        if (typeof n !== "string" || !FILE_NAME_RE.test(n)) {
          return jsonResponse(400, { error: "bad_name" });
        }
      }
      const files: Record<string, string | null> = {};
      await Promise.all(
        names.map(async (n) => {
          files[n as string] = await kv.get(FILE_PREFIX + (n as string));
        }),
      );
      const meta = await readMeta(kv);
      return jsonResponseMaybeGzip(request, 200, {
        files,
        updatedAt: meta?.updatedAt ?? null,
      });
    }

    // クラウド点検（v304）: 指定ファイルの実物の印だけを返す読み取り専用の口。
    // アプリは manifest の fileHashes と比べて、新旧混在（送信中断で一部だけ
    // 古い世代が残った状態）を検出する。本文は返さないので、点検しても
    // 端末へ全ファイル（約46MB）を落とさずに済む。印の計算はサーバー側で
    // 実物から行うため、既存ファイルにメタデータが無くても検出できる。
    if (path === "/api/sync/check" && request.method === "POST") {
      const body: any = await readJsonBody(request);
      const names: unknown = body?.names;
      if (
        !Array.isArray(names) ||
        names.length === 0 ||
        names.length > MAX_FILES_PER_REQUEST
      ) {
        return jsonResponse(400, { error: "bad_names" });
      }
      for (const n of names) {
        if (typeof n !== "string" || !FILE_NAME_RE.test(n)) {
          return jsonResponse(400, { error: "bad_name" });
        }
      }
      const tokens: Record<string, string | null> = {};
      await Promise.all(
        names.map(async (n) => {
          const content = await kv.get(FILE_PREFIX + (n as string));
          tokens[n as string] =
            content === null ? null : computeSyncFileToken(content);
        }),
      );
      const meta = await readMeta(kv);
      return jsonResponse(200, {
        tokens,
        updatedAt: meta?.updatedAt ?? null,
      });
    }

    if (path === "/api/sync/push" && request.method === "POST") {
      const runPush = async (): Promise<Response> => {
      if (role === "read") return jsonResponse(403, { error: "read_only" });
      const body: any = await readJsonBody(request);
      const filesIn: unknown = body?.files;
      if (!filesIn || typeof filesIn !== "object" || Array.isArray(filesIn)) {
        return jsonResponse(400, { error: "bad_files" });
      }
      const entries = Object.entries(filesIn as Record<string, unknown>);
      if (entries.length === 0 || entries.length > 200) {
        return jsonResponse(400, { error: "bad_files" });
      }
      // 巡回キーは巡回ファイルと提案受け口の書き込み（削除は不可）だけに絞る。
      if (role === "patrol") {
        for (const [name, content] of entries) {
          if (!PATROL_WRITABLE_FILES.has(name) || typeof content !== "string") {
            return jsonResponse(403, { error: "patrol_scope" });
          }
        }
      }
      let totalChars = 0;
      for (const [name, content] of entries) {
        if (!FILE_NAME_RE.test(name))
          return jsonResponse(400, { error: "bad_name" });
        if (content !== null && typeof content !== "string") {
          return jsonResponse(400, { error: "bad_content" });
        }
        if (typeof content === "string") totalChars += content.length;
      }
      if (totalChars > MAX_PUSH_TOTAL_CHARS) {
        return jsonResponse(413, { error: "too_large" });
      }

      // 競合チェック: クライアントが根拠にした更新時刻と現在の実物が
      // 食い違えば 409。先に別端末が送っていた場合の上書きを防ぐ。
      const current = await readMeta(kv);
      const baseUpdatedAt: unknown = body?.baseUpdatedAt;
      if (current) {
        if (baseUpdatedAt !== current.updatedAt) {
          return jsonResponse(409, {
            error: "conflict",
            updatedAt: current.updatedAt,
          });
        }
      } else if (baseUpdatedAt !== null && baseUpdatedAt !== undefined) {
        return jsonResponse(409, { error: "conflict", updatedAt: null });
      }

      // KV書き込み削減（v319）＋Worker資源対策（v370）:
      // 受け取ったファイルが既存と中身まで同じなら書き直さない。
      // v319 の判定は全ファイルの既存本文を読み、両側の内容の印を
      // 再計算していた。9MB級の送信（46本）ではその計算で Worker が
      // CPU/メモリ上限に当たり exceededResources → HTTP 503 になった
      // （2026-12-24 実測: 07:55 JST に3件、CPU 1.2〜1.8秒）。
      // 通常送信では manifest の fileHashes（端末が計算済みの印）と
      // クラウド側 manifest の印を比べるだけで同一/変更が決まるので、
      // 本文の読み直しも印の再計算もしない。印で決められない分
      // （manifest 無しの修理・巡回送信、印の載っていないファイル、
      // 直接書き換えられる巡回/提案受け口）だけ実物と比べる。
      // 実物が manifest と食い違う「新旧混在」の検出・修理は
      // /api/sync/check（実物から印を計算する口）の担当のまま。
      const parseManifestHashes = (
        content: string | null,
      ): Record<string, string> | null => {
        if (!content) return null;
        try {
          const parsed = JSON.parse(content);
          const hashes = parsed?.fileHashes;
          if (hashes && typeof hashes === "object" && !Array.isArray(hashes)) {
            return hashes as Record<string, string>;
          }
        } catch {
          /* 読めなければ印なしとして実物判定へ倒す */
        }
        return null;
      };
      const incomingManifestEntry = entries.find(
        ([name, content]) =>
          name === "manifest.json" && typeof content === "string",
      );
      const incomingHashes = incomingManifestEntry
        ? parseManifestHashes(incomingManifestEntry[1] as string)
        : null;
      // クラウド側 manifest は印の比較と exportedAt 判定にだけ使う
      // （約21KB。ファイル本文は読み直さない）。
      const existingManifest = incomingManifestEntry
        ? await kv.get(FILE_PREFIX + "manifest.json")
        : null;
      const existingHashes = parseManifestHashes(existingManifest);
      const manifestTokenIgnoringExportedAt = (
        content: string,
      ): string => {
        try {
          const parsed = JSON.parse(content);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const { exportedAt: _ignored, ...rest } = parsed;
            return computeSyncFileToken(JSON.stringify(rest));
          }
        } catch {
          /* 読めなければ通常の印で比べる */
        }
        return computeSyncFileToken(content);
      };

      const fileSet = new Set<string>(current?.files ?? []);
      // 実際に書く必要があるものだけを分ける。削除は、実物か meta の
      // 一覧に残っている時だけ「変更」と数える（既に無いものの削除は
      // 書き込みも meta 更新も要らない）。
      const toWrite: [string, string][] = [];
      const toDelete: string[] = [];
      let skippedCount = 0;
      let fileSetChanged = false;
      // 実物との比較が要る分だけ、並列度を抑えて1本ずつ判定する
      // （本文を全部抱え込まない。判定が終われば解放される）。
      const needsExistingCheck: [string, string | null][] = [];
      for (const [name, content] of entries) {
        if (content === null) {
          if (fileSet.has(name)) {
            toDelete.push(name);
            fileSet.delete(name);
          } else {
            // meta に無い削除は、孤児の実物が残っているかだけ確認する
            needsExistingCheck.push([name, null]);
          }
          continue;
        }
        const text = content as string;
        if (name === "manifest.json") {
          if (
            existingManifest !== null &&
            manifestTokenIgnoringExportedAt(existingManifest) ===
              manifestTokenIgnoringExportedAt(text)
          ) {
            skippedCount++;
            if (!fileSet.has(name)) fileSetChanged = true;
            fileSet.add(name);
          } else {
            toWrite.push([name, text]);
            fileSet.add(name);
          }
          continue;
        }
        const incomingToken = incomingHashes?.[name];
        const existingToken = existingHashes?.[name];
        if (
          body?.force !== true &&
          !PATROL_WRITABLE_FILES.has(name) &&
          typeof incomingToken === "string" &&
          typeof existingToken === "string"
        ) {
          if (incomingToken === existingToken) {
            skippedCount++;
            if (!fileSet.has(name)) fileSetChanged = true;
          } else {
            toWrite.push([name, text]);
          }
          fileSet.add(name);
          continue;
        }
        if (!current && body?.force !== true) {
          // クラウドが空なら実物確認は要らない（初回送信の読み直し削減）
          toWrite.push([name, text]);
          fileSet.add(name);
          continue;
        }
        needsExistingCheck.push([name, text]);
      }
      await mapWithConcurrency(needsExistingCheck, 6, async ([name, text]) => {
        const existing = await kv.get(FILE_PREFIX + name);
        if (text === null) {
          if (existing !== null) toDelete.push(name);
          else skippedCount++;
          return;
        }
        const unchanged =
          existing !== null &&
          (existing === text ||
            computeSyncFileToken(existing) === computeSyncFileToken(text));
        if (unchanged) {
          skippedCount++;
          if (!fileSet.has(name)) fileSetChanged = true;
        } else {
          toWrite.push([name, text]);
        }
        fileSet.add(name);
      });
      const hasChanges =
        toWrite.length > 0 || toDelete.length > 0 || fileSetChanged;

      // 何も変わっていなければ manifest も meta も書かず、現在の
      // 更新時刻のまま成功を返す。巡回ファイルの同一送信もここで止まり、
      // 控え作成・索引・本体・meta の4書き込みが全部省かれる。
      if (!hasChanges && current) {
        return jsonResponse(200, {
          ok: true,
          updatedAt: current.updatedAt,
          totalParts: current.totalParts,
          writtenCount: 0,
          skippedCount,
        });
      }

      // 巡回キーによる巡回ファイル上書きは、直前の版を控えへ退避してから反映する。
      if (
        role === "patrol" &&
        entries.some(([name]) => name === PATROL_FILE_NAME)
      ) {
        await backupPatrolBeforeOverwrite(kv);
      }

      let manifestContent: string | null = null;
      // 削除と本文の書き込みは並列度を抑えて並行に（v370）。
      // 直列だと34本で約20秒かかり、その間の切断が Load failed や
      // 新旧混在の入口になっていた。書き込み本数（KV枠）は変わらない。
      await mapWithConcurrency(toDelete, 6, async (name) => {
        await kv.delete(FILE_PREFIX + name);
      });
      // manifest は変更がある時の確定印として、exportedAt だけの差分でも
      // 書く（省略するのは変更が無い時だけ）。
      const manifestEntry = entries.find(
        ([name, content]) =>
          name === "manifest.json" && typeof content === "string",
      );
      const manifestReadded =
        !!manifestEntry &&
        !toWrite.some(([name]) => name === "manifest.json");
      const writeEntries = manifestReadded
        ? [...toWrite, [manifestEntry[0], manifestEntry[1] as string] as [string, string]]
        : toWrite;
      // 確定印として書き直す manifest は「省略」には数えない
      if (manifestReadded && skippedCount > 0) skippedCount--;
      // manifest は最後に書く（v370）: 途中で止まっても、古い
      // manifest の印が指す先が先に進む形にしないため。
      const nonManifestWrites = writeEntries.filter(
        ([name]) => name !== "manifest.json",
      );
      const manifestWrite = writeEntries.find(
        ([name]) => name === "manifest.json",
      );
      await mapWithConcurrency(nonManifestWrites, 6, async ([name, content]) => {
        await kv.put(FILE_PREFIX + name, content);
      });
      if (manifestWrite) {
        await kv.put(FILE_PREFIX + "manifest.json", manifestWrite[1]);
        manifestContent = manifestWrite[1];
      }
      if (manifestContent === null && fileSet.has("manifest.json")) {
        manifestContent =
          existingManifest ??
          (await kv.get(FILE_PREFIX + "manifest.json"));
      }
      let totalParts = current?.totalParts ?? 1;
      let totalProblems = current?.totalProblems ?? 0;
      if (manifestContent) {
        try {
          const manifest = JSON.parse(manifestContent);
          if (typeof manifest?.totalParts === "number")
            totalParts = manifest.totalParts;
          if (typeof manifest?.totalProblems === "number")
            totalProblems = manifest.totalProblems;
        } catch {
          /* manifest が読めなくても送信自体は成立させる */
        }
      }
      // 同時送信の排他（v290）: ファイルを書き終えて meta を進める直前に
      // 土台を再確認する。同じ baseUpdatedAt で並行送信していた相手が先に
      // meta を進めていたら、こちらは 409 で止める（クライアントは既存の
      // 競合時自動合体・再送に乗る）。途中まで書いたファイルは meta が
      // 進まないため受信側からは見えず、再送で正しい中身に上書きされる。
      const latest = await readMeta(kv);
      const latestUpdatedAt = latest?.updatedAt ?? null;
      const expectedUpdatedAt = current?.updatedAt ?? null;
      if (latestUpdatedAt !== expectedUpdatedAt) {
        return jsonResponse(409, {
          error: "conflict",
          updatedAt: latestUpdatedAt,
        });
      }
      // 更新時刻は土台より必ず進める（同じミリ秒の送信が続いても
      // 次の競合チェックで区別できるようにする）
      let updatedAtMs = Date.now();
      if (current) {
        const baseMs = Date.parse(current.updatedAt);
        if (Number.isFinite(baseMs) && updatedAtMs <= baseMs) {
          updatedAtMs = baseMs + 1;
        }
      }
      const meta: SyncMeta = {
        updatedAt: new Date(updatedAtMs).toISOString(),
        totalParts,
        totalProblems,
        files: Array.from(fileSet).sort(),
      };
      await kv.put(META_KEY, JSON.stringify(meta));
      // 巡回の新着通知（v264）: 巡回キーが巡回ファイルを書いた時だけ。
      // 端末側の書き戻し（既読・承認など）では鳴らさない。送信の成否は
      // 同期の応答に影響させない。
      if (role === "patrol") {
        const patrolEntry = entries.find(
          ([name, content]) =>
            name === PATROL_FILE_NAME && typeof content === "string",
        );
        if (patrolEntry) {
          const notify = notifyPatrolUpdated(
            kv,
            patrolEntry[1] as string,
          ).catch(() => {});
          if (ctx) ctx.waitUntil(notify);
          else await notify;
        }
      }
      return jsonResponse(200, {
        ok: true,
        updatedAt: meta.updatedAt,
        totalParts: meta.totalParts,
        writtenCount: writeEntries.length,
        skippedCount,
      });
      };
      const result = syncPushQueue.then(runPush, runPush);
      syncPushQueue = result.catch(() => undefined);
      return await result;
    }

    return jsonResponse(404, { error: "not_found" });
  } catch (err: any) {
    return jsonResponse(500, {
      error: "internal",
      message: String(err?.message || err),
    });
  }
}

export default {
  async fetch(
    request: Request,
    env: SyncWorkerEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<Response> {
    const url = new URL(request.url);
    // 試用環境ではLINE連携を止める（v404）
    if (env.APP_ENV === "staging" && url.pathname.startsWith("/api/line/")) {
      return jsonResponse(404, { error: "not_found" });
    }
    // LINE連携（/api/line/* 以外は null が返り、そのまま従来処理へ落ちる）
    const lineRes = await lineRoutes(request, env);
    if (lineRes) return lineRes;
    if (url.pathname.startsWith("/api/")) {
      const preflight = corsPreflight(request, env);
      if (preflight) return preflight;
    }
    if (url.pathname.startsWith("/api/push/")) {
      return withCors(request, env, await handlePushRequest(request, env));
    }
    if (url.pathname.startsWith("/api/sync/")) {
      return withCors(request, env, await handleSyncRequest(request, env, ctx));
    }
    if (env.ASSETS) {
      const res = await env.ASSETS.fetch(request);
      // v372: 制限付きiframe（不透明オリジン）から埋め込まれた時、Viteが付ける
      // crossorigin付きのJS/CSS読み込みがCORSで遮断され真っ白になるため、
      // 静的ファイル配信にだけ Access-Control-Allow-Origin: * を付ける。
      // 同期API（/api/*）はここを通らないので対象外。静的ファイルは公開物のみ。
      const withCors = (r: Response): Response => {
        if (request.method !== "GET" && request.method !== "HEAD") return r;
        const headers = new Headers(r.headers);
        headers.set("Access-Control-Allow-Origin", "*");
        return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
      };
      // SPA フォールバック: 実ファイルが無い HTML 遷移だけ index.html を返す
      if (
        res.status === 404 &&
        request.method === "GET" &&
        (request.headers.get("Accept") || "").includes("text/html")
      ) {
        const indexReq = new Request(
          new URL("/index.html", url.origin).toString(),
          {
            method: "GET",
            headers: request.headers,
          },
        );
        const indexRes = await env.ASSETS.fetch(indexReq);
        if (indexRes.ok) return withCors(indexRes);
      }
      return withCors(res);
    }
    return new Response("Not Found", { status: 404 });
  },

  // 復習リマインド（v264）: wrangler.jsonc の cron（15分ごと）で回り、
  // 設定時刻（JST）を過ぎた購読へ1日1回だけ送る。
  async scheduled(
    _event: unknown,
    env: SyncWorkerEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<void> {
    if (env.APP_ENV === "staging") return;
    if (!env.SYNC_KV) return;
    const run = runReviewReminders(env.SYNC_KV).catch(() => {});
    if (ctx) ctx.waitUntil(run);
    else await run;
  },
};
