/**
 * Dexie（IndexedDB）によるコレクション保存の土台（v94〜、段階移行の第1段階）。
 *
 * 目的: localStorage（iOS では約5MB上限）に置かれていた大きめのコレクションを
 * IndexedDB へ移し、容量圧迫を解く。Gist 同期の形式・JSON の中身は変えず、
 * 端末内の置き場所だけを変える。
 *
 * このモジュールは「キー → JSON文字列まるごと1レコード」の単純な置き場だけを提供し、
 * 移行・検証・フォールバックの判断は dexieCollection.ts が担う。
 * 問題本体（storage.ts）や経験則ノート等が使う既存の IndexedDB とは別データベース
 * （ScienceDexieDB）なので、既存の保存には一切触れない。
 */
import Dexie, { type Table } from 'dexie';

export interface DexieCollectionRow {
  /** localStorage と同じキー文字列（例: 'science_mistake_records'） */
  key: string;
  /** コレクションを JSON.stringify した文字列そのもの（形式は従来と同一） */
  json: string;
  /** 要素数（移行検証用。配列でないコレクションは dexieCollection 側の数え方に従う） */
  count: number;
  /** 最終書き込み時刻（ミリ秒） */
  updatedAt: number;
}

export class ScienceDexieDB extends Dexie {
  collections!: Table<DexieCollectionRow, string>;

  constructor(name: string = 'ScienceDexieDB') {
    super(name);
    this.version(1).stores({
      collections: 'key',
    });
  }
}

let sharedDb: ScienceDexieDB | null = null;

export function getSharedDexieDB(): ScienceDexieDB {
  if (!sharedDb) sharedDb = new ScienceDexieDB();
  return sharedDb;
}

/** テスト用: 共有インスタンス差し替え（fake-indexeddb 上の使い捨てDBを使うため） */
export function __setSharedDexieDBForTests(db: ScienceDexieDB | null): void {
  sharedDb = db;
}

export async function dexieGetCollectionRow(
  key: string,
  db: ScienceDexieDB = getSharedDexieDB()
): Promise<DexieCollectionRow | undefined> {
  return db.collections.get(key);
}

export async function dexiePutCollectionRow(
  key: string,
  json: string,
  count: number,
  db: ScienceDexieDB = getSharedDexieDB()
): Promise<void> {
  await db.collections.put({ key, json, count, updatedAt: Date.now() });
}
