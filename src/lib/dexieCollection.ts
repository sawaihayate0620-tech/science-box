/**
 * localStorage コレクション → Dexie（IndexedDB）への段階移行（v94〜）。
 *
 * 対象コレクションの公開インターフェース（loadXxx / saveXxx の同期シグネチャ）は
 * 変えず、内部だけを差し替えるための共通の仕組み。
 *
 * 安全の約束（データ事故ゼロ）:
 * - v277: 移行が検証済みになったら旧データ（localStorage）の凍結コピーを落とす
 *   （localStorage上限対策。旧が無い状態は指紋照合で「未変更」扱いになる）。
 * - 移行は「旧 → 新へコピーし、読み戻して文字列と件数が一致したら新を正とする。
 *   合わなければ旧のまま動く（移行済みマークを付けない）」。
 * - 読み込みは「メモリ上のキャッシュ（=新）→ 旧」の順にフォールバックし、
 *   新側の失敗で読み込みが例外になる経路を作らない。
 * - 移行は冪等: 同じキーへの再実行はコピーし直しになるだけで、二重化しない
 *   （コレクションまるごと1レコードの置き換えなので要素が増えることはない）。
 * - 移行前に保存が先行した場合、その内容は「まだ移行が済んでいない新側」との
 *   競合でのみ正になる（検証済みの新側レコードが既にある場合はそちらが正で、
 *   先行した保存は同期読みした初期状態の保存し直しとして破棄する）。
 *   古い移行コピーで新しい保存を上書きすることも、その逆もしない。
 * - 移行後の保存で Dexie 書き込みに失敗したら、旧へ書き戻して移行済みマークを外し、
 *   次回起動で旧から移し直せる状態に戻す。
 *
 * 移行済みマークは localStorage の小さなキー（science_dexie_meta_<元キー>）に
 * 件数だけを置く。本文は置かないので容量は増えない。
 */
import { dexieGetCollectionRow, dexiePutCollectionRow } from './dexieStore';
import { notifySaveFailure } from './saveNotice';

export type DexieCollectionStatus = 'idle' | 'migrating' | 'migrated' | 'failed';

/** JSON文字列の中の要素数を数える。数えられない形なら null（=移行検証に使えない） */
export type CollectionCountOf = (json: string) => number | null;

/** 配列コレクション用の数え方 */
export const countArrayJson: CollectionCountOf = (json: string): number | null => {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.length : null;
  } catch {
    return null;
  }
};

interface KeyState {
  status: DexieCollectionStatus;
  /** 最後に確定した内容（新側の内容、または保存された最新内容） */
  cacheJson: string | null;
  /** 最後に購読者へ通知した内容（同じ内容の再通知を防ぐ。v95） */
  lastNotifiedJson: string | null;
  /** 起動後に save が先行したか（移行コピーより保存内容を優先するための印） */
  dirty: boolean;
  listeners: Set<(json: string) => void>;
  writeChain: Promise<void>;
  migrationPromise: Promise<void> | null;
}

const states = new Map<string, KeyState>();

function stateFor(key: string): KeyState {
  let s = states.get(key);
  if (!s) {
    s = {
      status: 'idle',
      cacheJson: null,
      lastNotifiedJson: null,
      dirty: false,
      listeners: new Set(),
      writeChain: Promise.resolve(),
      migrationPromise: null,
    };
    states.set(key, s);
  }
  return s;
}

/** テスト用: キー単位の状態を初期化する */
export function __resetDexieCollectionStateForTests(key?: string): void {
  if (key) states.delete(key);
  else states.clear();
}

export function getDexieCollectionStatus(key: string): DexieCollectionStatus {
  return stateFor(key).status;
}

// ---------------------------------------------------------------------------
// 移行済みマーク（localStorage の小さなキー。本文は置かない）
// ---------------------------------------------------------------------------

const META_KEY_PREFIX = 'science_dexie_meta_';

/** 保存失敗通知に出すコレクション名（キー→表示名） */
const COLLECTION_LABELS: Record<string, string> = {
  science_mistake_records: 'ミス記録の保存',
  science_side_memos: '付箋メモの保存',
  science_correction_records: '添削記録の保存',
  science_selected_mistakes: '選択式ミス記録の保存',
  science_stuck_events: '詰まりイベントの保存',
  science_mistake_judgments: 'ミス判定の保存',
  science_mistake_patterns: 'ミスパターンの保存',
  science_muse_patrol: '巡回データの保存',
};

interface CollectionMeta {
  migrated: true;
  count: number;
  at: number;
  /**
   * 移行確定時点での旧（localStorage）内容の指紋。
   * 次回起動で旧の指紋がこれと一致すれば「旧は凍結された控えのまま」なので
   * 新側が正。一致しなければ「旧が外部から書き換えられた」（復元・シード等）
   * ので、旧を新しい正として移し直す。
   */
  legacyHash: number;
}

/** 文字列の簡易指紋（djb2）。null（キー無し）は -1 */
function hashJsonString(json: string | null): number {
  if (json === null) return -1;
  let h = 5381;
  for (let i = 0; i < json.length; i++) {
    h = ((h << 5) + h + json.charCodeAt(i)) | 0;
  }
  return h;
}

function readMeta(key: string): CollectionMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.migrated === true && typeof parsed.count === 'number') {
      return parsed as CollectionMeta;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeMeta(key: string, count: number): boolean {
  try {
    const meta: CollectionMeta = {
      migrated: true,
      count,
      at: Date.now(),
      legacyHash: hashJsonString(readLegacyJson(key)),
    };
    localStorage.setItem(META_KEY_PREFIX + key, JSON.stringify(meta));
    return true;
  } catch {
    // v289: 成否を返す。目印が書けていないのに旧コピーを消すと、
    // 次回起動で「移すものが無い」空扱いになり記録が見えなくなる。
    return false;
  }
}

function clearMeta(key: string): void {
  try {
    localStorage.removeItem(META_KEY_PREFIX + key);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// 旧（localStorage）読み書き
// ---------------------------------------------------------------------------

function readLegacyJson(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 旧へ書く。成功したら true（容量超過など失敗したら false） */
function writeLegacyJson(key: string, json: string): boolean {
  try {
    localStorage.setItem(key, json);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// キャッシュと購読（フック側が移行完了後に最新内容へ追随するため）
// ---------------------------------------------------------------------------

export function getDexieCollectionCache(key: string): string | null {
  return stateFor(key).cacheJson;
}

export function subscribeDexieCollection(
  key: string,
  listener: (json: string) => void
): () => void {
  const s = stateFor(key);
  s.listeners.add(listener);
  return () => {
    s.listeners.delete(listener);
  };
}

function notify(key: string): void {
  const s = stateFor(key);
  if (s.cacheJson === null) return;
  // 同じ内容は二度通知しない（v95）。移行の再実行や検証の再通過で notify が
  // 繰り返し呼ばれても、購読側（= React の setState）は新しい内容のときだけ
  // 動くようにし、通知→再描画→保存→再通知のような更新の連鎖が構造的に
  // 起きないことを保証する。
  if (s.lastNotifiedJson === s.cacheJson) return;
  s.lastNotifiedJson = s.cacheJson;
  const json = s.cacheJson;
  s.listeners.forEach((listener) => {
    try {
      listener(json);
    } catch {
      /* 購読側の失敗で移行処理を止めない */
    }
  });
}

// ---------------------------------------------------------------------------
// 移行本体
// ---------------------------------------------------------------------------

/**
 * 移行を開始する（loadXxx から呼ばれる。同期インターフェースを保つため
 * 呼び出し側は待たない）。同じキーでは1回だけ走り、失敗しても次回起動で再試行される。
 */
export function ensureDexieCollectionMigration(key: string, countOf: CollectionCountOf): Promise<void> {
  const s = stateFor(key);
  if (s.status === 'migrated') return Promise.resolve();
  if (s.migrationPromise) return s.migrationPromise;
  s.status = 'migrating';
  // 旧の内容はこの時点（同期読み直後・マウント時の保存が走る前）で確定させる
  const legacyAtStart = readLegacyJson(key);
  s.migrationPromise = migrate(key, countOf, legacyAtStart).finally(() => {
    s.migrationPromise = null;
  });
  return s.migrationPromise;
}

async function migrate(key: string, countOf: CollectionCountOf, legacyAtStart: string | null): Promise<void> {
  const s = stateFor(key);
  try {
    const meta = readMeta(key);
    const row = await dexieGetCollectionRow(key);
    const legacyNow = legacyAtStart;

    if (row) {
      // 新側が「保存時の件数」と「自分自身のJSONの件数」で一致するか検証する
      const rowCount = countOf(row.json);
      const rowValid = rowCount !== null && rowCount === row.count;
      // 旧が移行確定時点から変わっていないか（凍結された控えのままか）も見る。
      // 旧が外部から書き換えられていたら、そちらが新しい正なので移し直す。
      const legacyUntouched =
        legacyNow === null ||
        (meta && typeof meta.legacyHash === 'number'
          ? hashJsonString(legacyNow) === meta.legacyHash
          : legacyNow === row.json);
      const legacyRewritten = !!(meta?.migrated && legacyNow !== null && !legacyUntouched);
      const metaVerified = !!(meta?.migrated && rowValid && row.count === meta.count && legacyUntouched);
      // v289: 目印が無い／件数が食い違っても、行データ自体が検証できれば
      // そちらを正として採用する（目印書き込み失敗や clearMeta 経路の後でも
      // 「データがあるのに空扱い」にしない）。ただし旧が外部から書き換え
      // られた場合と、目印なしで旧だけが残っている場合は旧を正とする
      // 従来の優先順位を守る。移行前に先行した保存がある場合も、検証済みの
      // 新側がある時だけ先行保存を破棄し、それ以外は保存内容を優先する。
      const adoptRow =
        rowValid &&
        !legacyRewritten &&
        (legacyNow === null || legacyNow === row.json || !!meta?.migrated) &&
        !(s.dirty && s.cacheJson !== null && s.cacheJson !== row.json && !metaVerified);
      if (adoptRow) {
        s.cacheJson = row.json;
        s.dirty = false;
        s.status = 'migrated';
        // 目印が書けた時だけ旧コピーを落とす（書けなければ旧を残す）
        if (writeMeta(key, row.count)) {
          try { localStorage.removeItem(key); } catch { /* 消せなくても動く */ }
        }
        notify(key);
        return;
      }
      // 検証不一致 or 旧の書き換え検知 → 旧から移し直す（下へフォールスルー）
    }

    // 未移行（または検証不一致・旧の書き換え検知）: コピー元は「保存済みキャッシュ → 旧」の順
    const sourceJson = s.cacheJson ?? legacyAtStart;
    if (sourceJson === null) {
      // 移すものが無い（旧キー自体が無い=空コレクション）。旧を消す操作はしていない。
      s.status = 'migrated';
      return;
    }
    const count = countOf(sourceJson);
    if (count === null) {
      s.status = 'failed';
      return;
    }
    await dexiePutCollectionRow(key, sourceJson, count);
    const back = await dexieGetCollectionRow(key);
    if (!back || back.json !== sourceJson || back.count !== count) {
      // 検証不一致: 移行済みマークを付けず、旧のまま動く
      s.status = 'failed';
      return;
    }
    s.status = 'migrated';
    if (writeMeta(key, count)) {
      try { localStorage.removeItem(key); } catch { /* 消せなくても動く */ }
    }
    if (!s.dirty) {
      s.cacheJson = back.json;
      notify(key);
    } else if (s.cacheJson !== null && s.cacheJson !== back.json) {
      // 移行中に新しい保存があったら、その内容を新側へ書き戻して正とする
      const cacheCount = countOf(s.cacheJson);
      if (cacheCount !== null) {
        await dexiePutCollectionRow(key, s.cacheJson, cacheCount);
        writeMeta(key, cacheCount);
      }
    }
  } catch {
    // Dexie が開けない等の失敗: 旧のまま動く（次回起動で再試行）
    s.status = 'failed';
  }
}

// ---------------------------------------------------------------------------
// 保存
// ---------------------------------------------------------------------------

/**
 * コレクションを保存する（saveXxx から呼ばれる）。
 * - 移行が済むまでは旧にも書く（旧を常に最新に保ち、移行失敗時も旧で動き続けられる）。
 * - 移行後は Dexie のみへ書く（localStorage の容量圧迫が解ける）。
 * - Dexie 書き込みに失敗したら旧へ書き戻し、移行済みマークを外して次回再移行可能にする。
 * 戻り値は「移行前に旧へ書く必要があった場合の成否」。移行後は true（失敗時は
 * フォールバックで旧へ書くため、呼び出し側の成否契約は従来どおりに保たれる）。
 */
export function persistDexieCollection(
  key: string,
  json: string,
  countOf: CollectionCountOf,
  label?: string
): boolean {
  const s = stateFor(key);
  s.cacheJson = json;
  s.dirty = true;

  let legacyOk = true;
  // 移行済みマークがある間（前回までに検証済みの新側がある）は、移行の結果が
  // 出るまで旧へ書かない。マウント直後の「初期状態の保存し直し」が旧を
  // 空で塗り替えてしまうと、旧の書き換え検知（指紋照合）が誤作動するため。
  // 移行が失敗に終わった後の保存では、従来どおり旧へ書いて復旧可能に保つ。
  const hasVerifiedMeta = !!readMeta(key)?.migrated;
  if (s.status !== 'migrated' && !(hasVerifiedMeta && s.status !== 'failed')) {
    legacyOk = writeLegacyJson(key, json);
  }

  const count = countOf(json);
  if (count === null) return legacyOk;

  void queueDexieWrite(key, json, countOf, label);
  return legacyOk;
}

/**
 * Dexie への書き込みを直列化して実行する。戻り値は「どこかに保存できたか」。
 * Dexie も旧への書き戻しも失敗した時だけ保存失敗を通知する（v289。
 * 書き戻しが成功していれば記録は旧に残るので通知しない）。
 */
function queueDexieWrite(
  key: string,
  json: string,
  countOf: CollectionCountOf,
  label?: string
): Promise<boolean> {
  const s = stateFor(key);
  const count = countOf(json);
  if (count === null) return Promise.resolve(false);
  const noticeLabel = label ?? COLLECTION_LABELS[key] ?? '記録の保存';

  const run = async (): Promise<boolean> => {
    // 移行が走っている間は書き込みを待つ（移行の読み書きと競合させない）
    const st0 = stateFor(key);
    if (st0.migrationPromise) {
      try {
        await st0.migrationPromise;
      } catch {
        /* 移行失敗時も保存の試行は続ける */
      }
    }
    // 実行時点でもう最新でない書き込みは捨てる（移行で検証済みの新側を採用した
    // 後に、古い保存が遅れて届いて新側を上書きしてしまうのを防ぐ）
    if (stateFor(key).cacheJson !== json) return true;
    try {
      await dexiePutCollectionRow(key, json, count);
      // 書き戻し検証: 件数と文字列が一致したら移行済みとして扱う（失敗からの自動回復も兼ねる）
      const back = await dexieGetCollectionRow(key);
      const st = stateFor(key);
      if (st.cacheJson !== json) return true;
      if (back && back.json === json && back.count === count) {
        st.status = 'migrated';
        // 目印が書けた時だけ旧コピーを落とす（書けなければ旧を残す）
        if (writeMeta(key, count)) {
          try { localStorage.removeItem(key); } catch { /* 消せなくても動く */ }
        }
        return true;
      }
      throw new Error('dexie write verification failed');
    } catch {
      // Dexie へ書けなかった: 旧へ書き戻す。書き戻しが成功した時だけ
      // 移行済みマークを外す（v289: 書き戻しも失敗したのに目印まで消すと、
      // 次回起動で過去の記録まるごと空扱いになる）。
      const legacyOk = writeLegacyJson(key, json);
      const st = stateFor(key);
      if (legacyOk) {
        clearMeta(key);
        if (st.status === 'migrated') st.status = 'failed';
        return true;
      }
      if (st.status === 'migrated') st.status = 'failed';
      notifySaveFailure(noticeLabel, async () => {
        const latest = stateFor(key).cacheJson ?? json;
        return queueDexieWrite(key, latest, countOf, label);
      });
      return false;
    }
  };

  const result = s.writeChain.then(run, run);
  s.writeChain = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

/** テスト用: 溜まっている書き込みの完了を待つ */
export async function __flushDexieCollectionWritesForTests(key: string): Promise<void> {
  await stateFor(key).writeChain;
}
