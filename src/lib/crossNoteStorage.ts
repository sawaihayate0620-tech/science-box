/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CrossProblemNote,
  HeuristicRuleCard,
  CreateHeuristicCardInput,
  UpdateHeuristicRuleCardInput,
} from '../types';
import { repairBrokenQuoteText } from './selectionQuoteUtils';
import { formatLocalFileStamp } from './backupUtils';
import { notifySaveFailure } from './saveNotice';
import {
  sanitizeNoteComments,
  sanitizeBulletGroupLinks,
  sanitizeNoteProposalChanges,
} from './noteAnnotations';

const DB_NAME = 'ScienceCrossNotesDB';
const DB_VERSION = 2;
export const STORE_CROSS_NOTES = 'cross_notes';
const LOCAL_STORAGE_KEY_NOTES = 'science_cross_problem_notes';
const LOCAL_STORAGE_KEY_INITIALIZED = 'science_cross_notes_initialized';

// Sample initial heuristics data
export const INITIAL_CROSS_NOTES: CrossProblemNote[] = [
  {
    id: 'cross_note_rule_moving_vars',
    title: '動くものが2つ以上ある時の絶対ルール',
    category: '全般',
    content: `**動くものが2つ以上あるときは、絶対に同時に動かすな！**

1. **1文字固定法（予選決勝法）**
   まず $x$ を固定（定数とみなす）して、$y$ を動かしたときの最大・最小を $x$ の式 $M(x)$ として求める（予選）。
   次に、その $M(x)$ において $x$ を変域内で動かして全体の最大・最小を決定する（決勝）。

2. **独立か従属かの見極め**
   $x$ と $y$ が互いに影響を与えず独立に動くなら別々に最適化してよいが、$x + y = 1$ や $x^2 + y^2 \\le 1$ のように縛り合っている場合は**独立に動かしてはならない**。必ず1文字消去か領域図示を検討すること。`,
    relatedProblemIds: ['derangement_problem_root'],
    createdAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-06-01T08:00:00.000Z',
  },
  {
    id: 'cross_note_zero_check',
    title: '文字で割る前の0チェック',
    category: '全般',
    content: `**文字式で両辺を割る・分母に文字を置くときは、必ず「$0$ でないこと」を宣言・場合分けせよ。**

- 方程式 $ax = b$ を解くとき：
  - $a \\neq 0$ のとき：$x = \\frac{b}{a}$
  - $a = 0$ かつ $b = 0$ のとき：解はすべての実数（不定）
  - $a = 0$ かつ $b \\neq 0$ のとき：解なし（不能）
- 等比数列の公比 $r$ で割る時、漸化式 $a_{n+1} = p a_n + q$ で $p=1$ の場合分け、接線の傾きで $x$ 座標が一致する場合など、入試の減点トラップの7割は「0除算の無意識な見落とし」である。`,
    relatedProblemIds: [],
    createdAt: '2026-06-02T09:15:00.000Z',
    updatedAt: '2026-06-02T09:15:00.000Z',
  },
  {
    id: 'cross_note_two_var_minmax',
    title: '2変数の最大最小で迷ったら1文字固定',
    category: '微積分',
    content: `多変数関数の最大・最小問題で方針が立たない時は、以下の**3大アプローチ**を頭の中で順に点検せよ：

1. **1文字消去（代入法）**
   等式条件 $g(x, y) = 0$ があるなら、$y = f(x)$ と変形して1変数関数に帰着。ただし**消去した文字の存在範囲（$y$ の実数条件など）を必ず残る文字に引き継ぐこと！**
2. **主客転倒（存在条件・逆手流）**
   求めたい値を $k = f(x, y)$ とおき、「与えられた条件を満たす $(x, y)$ が存在するような $k$ の条件」を $D \\ge 0$ や領域の通過範囲から求める。
3. **1文字固定（スライス法）**
   3次元の立体や多変数関数は、平面 $x = t$ でスライスして断面の最大最小を求めてから $t$ を動かす。`,
    relatedProblemIds: [],
    createdAt: '2026-06-03T14:30:00.000Z',
    updatedAt: '2026-06-03T14:30:00.000Z',
  },
  {
    id: 'cross_note_complex_plane',
    title: '複素数平面 メモ',
    field: '数学Ⅲ',
    category: '数学Ⅲ',
    categories: ['数学Ⅲ', '複素数平面'],
    description: '共役複素数の処理、絶対値計算、極形式・回転・軌跡の鉄則まとめ',
    content: `複素数平面における入試頻出の定石とトラップ対策：

- **共役複素数の処理**
  実数条件は $z = \\bar{z}$、純虚数条件は $z = -\\bar{z}$ かつ $z \\neq 0$ と同値変形する。また $\\overline{z + w} = \\bar{z} + \\bar{w}$、$\\overline{zw} = \\bar{z}\\bar{w}$ を機械的に使え。

- **絶対値の2乗展開**
  $|z \\pm w|^2 = (z \\pm w)(\\bar{z} \\pm \\bar{w}) = |z|^2 \\pm 2\\mathrm{Re}(z\\bar{w}) + |w|^2$ を武器にせよ。絶対値を見たらまず2乗せよ。

- **円とアポロニウスの軌跡**
  $|z - c| = r$ は中心 $c$、半径 $r$ の円を表す。比の形 $|z - \\alpha| = k|z - \\beta|$ ($k > 0, k \\neq 1$) はアポロニウスの円となる。

- **回転と拡大縮小の公式**
  点 $z$ を点 $c$ を中心に角 $\\theta$ だけ回転し $r$ 倍した点は $w = c + r(\\cos\\theta + i\\sin\\theta)(z - c)$。必ず「中心を引いて回転し、中心を足し戻す」。

- **ド・モアブルの定理と $n$ 乗根**
  方程式 $z^n = 1$ の解は単位円周上に等間隔に並ぶ正 $n$ 角形の頂点である。解の総和 $\\sum_{k=0}^{n-1} \\omega^k = 0$ などの対称性をフル活用せよ。`,
    relatedProblemIds: [],
    createdAt: '2026-06-04T10:00:00.000Z',
    updatedAt: '2026-06-04T10:00:00.000Z',
  },
];

let dbInstance: IDBDatabase | null = null;

export function openCrossNotesDB(): Promise<IDBDatabase> {
  if (dbInstance) {
    return Promise.resolve(dbInstance);
  }

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this environment.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      // 既存ストア cross_notes は絶対に削除せず、存在しない場合のみ作成
      if (!db.objectStoreNames.contains(STORE_CROSS_NOTES)) {
        db.createObjectStore(STORE_CROSS_NOTES, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      dbInstance.onclose = () => {
        dbInstance = null;
      };
      dbInstance.onversionchange = () => {
        dbInstance?.close();
        dbInstance = null;
      };
      resolve(dbInstance);
    };

    request.onerror = () => {
      reject(request.error || new Error('Failed to open CrossNotes IndexedDB'));
    };

    request.onblocked = () => {
      console.warn('[CrossNotesDB] Database upgrade blocked by another open tab.');
    };
  });
}

export function closeCrossNotesDB(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

/**
 * Backup/sync to localStorage safely (ignoring quota errors if pictures are large)
 */
function syncToLocalStorage(notes: CrossProblemNote[]): boolean {
  // v277: 全文ミラーはlocalStorage上限を圧迫するので書かない。
  // IndexedDB保存に失敗した時のフォールバックとしてだけ使う。
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY_NOTES, JSON.stringify(notes));
    localStorage.setItem(LOCAL_STORAGE_KEY_INITIALIZED, 'true');
    return true;
  } catch {
    return false;
  }
}

function dropLocalStorageMirror() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.removeItem(LOCAL_STORAGE_KEY_NOTES);
    localStorage.setItem(LOCAL_STORAGE_KEY_INITIALIZED, 'true');
  } catch {
    /* 消せなくても動く */
  }
}

function loadFromLocalStorage(): CrossProblemNote[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY_NOTES);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as CrossProblemNote[];
  } catch {
    return null;
  }
  return null;
}

/**
 * Save CrossProblemNote array to IndexedDB (with localStorage backup mirror)
 */
export async function saveCrossNotes(notes: CrossProblemNote[]): Promise<boolean> {

  try {
    const db = await openCrossNotesDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_CROSS_NOTES], 'readwrite');
      const store = transaction.objectStore(STORE_CROSS_NOTES);

      transaction.oncomplete = () => { dropLocalStorageMirror(); resolve(true); };
      transaction.onerror = () => {
        console.error('Cross notes IndexedDB error:', transaction.error);
        reject(transaction.error || new Error('Transaction failed'));
      };

      const getKeysReq = store.getAllKeys();
      getKeysReq.onsuccess = () => {
        const existingKeys = (getKeysReq.result as (string | number)[]) || [];
        const newKeys = new Set(notes.map((n) => n.id));

        for (const key of existingKeys) {
          if (!newKeys.has(key as string)) {
            store.delete(key);
          }
        }

        for (const note of notes) {
          const cleanNote: CrossProblemNote = {
            ...note,
            attachedFile: null,
            chatHistory: Array.isArray(note.chatHistory)
              ? note.chatHistory.map((c) => (c ? (c.attachedFile ? { ...c, attachedFile: null } : c) : c))
              : [],
          };
          store.put(cleanNote);
        }
      };

      getKeysReq.onerror = () => {
        for (const note of notes) {
          const cleanNote: CrossProblemNote = {
            ...note,
            attachedFile: null,
            chatHistory: Array.isArray(note.chatHistory)
              ? note.chatHistory.map((c) => (c ? (c.attachedFile ? { ...c, attachedFile: null } : c) : c))
              : [],
          };
          store.put(cleanNote);
        }
      };
    });
  } catch (err) {
    console.warn('Falling back to localStorage for cross notes save:', err);
    if (syncToLocalStorage(notes)) return true;
    // v289: 退避も失敗したら無言にせず保存失敗を通知する
    notifySaveFailure('経験則ノートの保存', () => saveCrossNotes(notes));
    return false;
  }
}

/**
 * Load CrossProblemNote array from IndexedDB or localStorage.
 * Initializes with sample notes if this is the first visit.
 */
export async function loadCrossNotes(): Promise<CrossProblemNote[]> {
  // 1. Try loading from IndexedDB
  try {
    const db = await openCrossNotesDB();
    const notesFromDB = await new Promise<CrossProblemNote[]>((resolve, reject) => {
      const transaction = db.transaction([STORE_CROSS_NOTES], 'readonly');
      const store = transaction.objectStore(STORE_CROSS_NOTES);
      const req = store.getAll();

      req.onsuccess = () => {
        const results = req.result;
        if (Array.isArray(results) && results.length > 0) {
          resolve(results as CrossProblemNote[]);
        } else {
          resolve([]);
        }
      };

      req.onerror = () => {
        reject(req.error || new Error('Failed to read from cross_notes store'));
      };
    });

    if (notesFromDB.length > 0) {
      // If notes from DB are purely the sample notes, clear them
      const isPurelySampleNotes = notesFromDB.every((n) =>
        n.id === 'cross_note_rule_moving_vars' || n.id === 'cross_note_zero_check' || n.id === 'cross_note_two_var_minmax'
      );
      if (isPurelySampleNotes) {
        await saveCrossNotes([]);
        return [];
      }

      let hadBulkyMedia = false;
      const cleanNotes: CrossProblemNote[] = notesFromDB.map((n) => {
        let nModified = false;
        if (n.attachedFile !== null && n.attachedFile !== undefined) {
          nModified = true;
        }
        const safeChat = Array.isArray(n.chatHistory)
          ? n.chatHistory.map((c) => {
              if (c && (c.attachedFile || (c as any).file)) {
                nModified = true;
                return { ...c, attachedFile: null };
              }
              return c;
            })
          : [];
        if (nModified) hadBulkyMedia = true;
        return {
          ...n,
          title: n.title || '',
          content: repairBrokenQuoteText(n.content || ''),
          field: n.field || '',
          category: n.category || '',
          categories: Array.isArray(n.categories) ? n.categories : [],
          relatedProblemIds: Array.isArray(n.relatedProblemIds) ? n.relatedProblemIds : [],
          themes: Array.isArray(n.themes) ? n.themes : [],
          cards: Array.isArray(n.cards) ? n.cards : [],
          convertedBulletHashes: Array.isArray(n.convertedBulletHashes) ? n.convertedBulletHashes : [],
          noteComments: sanitizeNoteComments(n.noteComments),
          bulletGroupLinks: sanitizeBulletGroupLinks(n.bulletGroupLinks),
          recentProposalChanges: sanitizeNoteProposalChanges(n.recentProposalChanges),
          attachedFile: null,
          chatHistory: safeChat,
        };
      });

      if (hadBulkyMedia) {
        console.info('[CrossNotes] Stripped remaining bulky canvas/photo files from existing cross notes.');
        await saveCrossNotes(cleanNotes);
      }

      return cleanNotes;
    }
  } catch (err) {
    console.warn('IndexedDB cross notes read failed, checking localStorage fallback:', err);
  }

  // 2. Try localStorage fallback
  const localNotes = loadFromLocalStorage();
  if (localNotes && localNotes.length > 0) {
    const isPurelySampleNotes = localNotes.every((n) =>
      n.id === 'cross_note_rule_moving_vars' || n.id === 'cross_note_zero_check' || n.id === 'cross_note_two_var_minmax'
    );
    if (isPurelySampleNotes) {
      await saveCrossNotes([]);
      return [];
    }
    const cleanLocalNotes: CrossProblemNote[] = localNotes.map((n) => ({
      ...n,
      title: n.title || '',
      content: repairBrokenQuoteText(n.content || ''),
      field: n.field || '',
      category: n.category || '',
      categories: Array.isArray(n.categories) ? n.categories : [],
      relatedProblemIds: Array.isArray(n.relatedProblemIds) ? n.relatedProblemIds : [],
      themes: Array.isArray(n.themes) ? n.themes : [],
      cards: Array.isArray(n.cards) ? n.cards : [],
      convertedBulletHashes: Array.isArray(n.convertedBulletHashes) ? n.convertedBulletHashes : [],
          noteComments: sanitizeNoteComments(n.noteComments),
          bulletGroupLinks: sanitizeBulletGroupLinks(n.bulletGroupLinks),
          recentProposalChanges: sanitizeNoteProposalChanges(n.recentProposalChanges),
      attachedFile: null,
      chatHistory: Array.isArray(n.chatHistory) ? n.chatHistory : [],
    }));
    saveCrossNotes(cleanLocalNotes).catch(() => {});
    return cleanLocalNotes;
  }

  // 3. First time or empty: start completely clean
  if (typeof window !== 'undefined' && window.localStorage) {
    localStorage.setItem(LOCAL_STORAGE_KEY_INITIALIZED, 'true');
  }
  return [];
}

export const DEFAULT_CROSSNOTE_FIELDS: string[] = ['化学', '生物', '物理', '地学', '全般', 'その他'];
export const CROSSNOTE_CUSTOM_FIELDS_KEY = 'science_crossnote_custom_fields';

export function loadCrossNoteFields(): string[] {
  try {
    const raw = localStorage.getItem(CROSSNOTE_CUSTOM_FIELDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((f): f is string => typeof f === 'string' && f.trim().length > 0);
      }
    }
  } catch (_) {}
  return DEFAULT_CROSSNOTE_FIELDS;
}

export function saveCrossNoteFields(fields: string[]): void {
  try {
    localStorage.setItem(CROSSNOTE_CUSTOM_FIELDS_KEY, JSON.stringify(fields));
  } catch (_) {}
}

/**
 * 経験則ノート専用・完全厳格深層照合関数 (canonicalDeepEqual)
 * 
 * - プリミティブ: 厳格等価 (Object.is により NaN 同士も等価判定)
 * - 配列: 長さおよび全要素の順序通り再帰照合
 * - Plain Object: キー集合のソート比較および再帰照合
 * - 特殊型 (Date, RegExp, Map, Set, TypedArray, ArrayBuffer): それぞれの完全一致を検証
 * - 未対応型 (Function, Symbol 等) および 循環参照: 安全側に倒して即座に false (照合失敗)
 */
export function canonicalDeepEqual(a: any, b: any, visited = new WeakSet()): boolean {
  // 1. 同一参照または同一プリミティブ値 (NaN 同士の等価判定含む)
  if (Object.is(a, b)) return true;

  // 2. null または undefined の相違
  if (a === null || b === null || a === undefined || b === undefined) return false;

  // 3. 型が異なる場合
  if (typeof a !== typeof b) return false;

  // 4. プリミティブで値が一致しなかった場合 (typeof が object でない)
  if (typeof a !== 'object') {
    return false;
  }

  // 5. 循環参照ガード (検知時は安全側に倒して false)
  if (visited.has(a) || visited.has(b)) {
    console.error('[canonicalDeepEqual] Circular reference detected. Rejected for safety.');
    return false;
  }
  visited.add(a);
  visited.add(b);

  // 6. 配列の比較
  const isArrA = Array.isArray(a);
  const isArrB = Array.isArray(b);
  if (isArrA !== isArrB) return false;
  if (isArrA && isArrB) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!canonicalDeepEqual(a[i], b[i], visited)) return false;
    }
    return true;
  }

  // 7. 特殊組み込み型の比較
  // Date
  if (a instanceof Date || b instanceof Date) {
    if (!(a instanceof Date && b instanceof Date)) return false;
    return a.getTime() === b.getTime();
  }

  // RegExp
  if (a instanceof RegExp || b instanceof RegExp) {
    if (!(a instanceof RegExp && b instanceof RegExp)) return false;
    return a.source === b.source && a.flags === b.flags;
  }

  // ArrayBuffer
  if (a instanceof ArrayBuffer || b instanceof ArrayBuffer) {
    if (!(a instanceof ArrayBuffer && b instanceof ArrayBuffer)) return false;
    if (a.byteLength !== b.byteLength) return false;
    const viewA = new Uint8Array(a);
    const viewB = new Uint8Array(b);
    for (let i = 0; i < viewA.length; i++) {
      if (viewA[i] !== viewB[i]) return false;
    }
    return true;
  }

  // TypedArray (Uint8Array, Int32Array 等)
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!(ArrayBuffer.isView(a) && ArrayBuffer.isView(b))) return false;
    if (a.constructor !== b.constructor) return false;
    const taA = a as any;
    const taB = b as any;
    if (taA.length !== taB.length) return false;
    for (let i = 0; i < taA.length; i++) {
      if (taA[i] !== taB[i]) return false;
    }
    return true;
  }

  // Map
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map)) return false;
    if (a.size !== b.size) return false;
    for (const [key, valA] of a.entries()) {
      if (!b.has(key)) return false;
      if (!canonicalDeepEqual(valA, b.get(key), visited)) return false;
    }
    return true;
  }

  // Set
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set && b instanceof Set)) return false;
    if (a.size !== b.size) return false;
    const arrA = Array.from(a);
    const arrB = Array.from(b);
    for (const itemA of arrA) {
      const match = arrB.some((itemB) => canonicalDeepEqual(itemA, itemB, visited));
      if (!match) return false;
    }
    return true;
  }

  // Blob / File
  if (typeof Blob !== 'undefined' && (a instanceof Blob || b instanceof Blob)) {
    if (!(a instanceof Blob && b instanceof Blob)) return false;
    if (a.size !== b.size || a.type !== b.type) return false;
  }

  // 8. Plain Object の比較
  const protoA = Object.getPrototypeOf(a);
  const protoB = Object.getPrototypeOf(b);
  if (protoA !== Object.prototype && protoA !== null && protoB !== Object.prototype && protoB !== null) {
    if (protoA !== protoB) return false;
  }

  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();

  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    if (keysA[i] !== keysB[i]) return false;
    const key = keysA[i];
    if (!canonicalDeepEqual(a[key], b[key], visited)) return false;
  }

  return true;
}

// ============================================================================
// 段階B-2: 単一カードCRUD処理（最新IndexedDB基準・アトミック更新・制限付き更新）
// ============================================================================

/**
 * 経験則カード用グローバル一意ID生成
 * - crypto.randomUUID() を最優先
 * - 利用不可環境では crypto.getRandomValues() による UUIDv4 組み立て
 * - 極限環境ではミリ秒 + 高精度タイマー + 乱数によるフォールバック
 * - 重複検知時は最大3回まで再生成
 */
export function generateHeuristicCardId(existingCardIds?: Set<string>): string {
  const generateRawId = (): string => {
    // 1. crypto.randomUUID()
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `hrc_${crypto.randomUUID()}`;
    }

    // 2. crypto.getRandomValues()
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40; // Version 4
      bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variant RFC4122
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      return `hrc_${uuid}`;
    }

    // 3. 極限フォールバック
    const timestamp = Date.now().toString(36);
    const perf = (typeof performance !== 'undefined' ? performance.now() : 0).toString(36).replace('.', '');
    const rand = Math.random().toString(36).substring(2, 10);
    return `hrc_${timestamp}_${perf}_${rand}`;
  };

  let id = generateRawId();
  if (!existingCardIds) return id;

  let retries = 0;
  while (existingCardIds.has(id) && retries < 3) {
    console.warn(`[generateHeuristicCardId] カードIDの重複を検知しました。再生成します: ${id}`);
    id = generateRawId();
    retries++;
  }

  if (existingCardIds.has(id)) {
    throw new Error('カードIDの生成に失敗しました（ID衝突が解消できませんでした）。');
  }

  return id;
}

/**
 * 単一カードの追加（IndexedDB最新データ基準・アトミック処理）
 * - 全ノートの最新カードIDを走査して重複のないIDを発行
 * - 対象ノートのみを更新し、他のノートには一切手を加えない
 */
export async function addCardToCrossNote(
  noteId: string,
  cardInput: CreateHeuristicCardInput
): Promise<{ updatedNote: CrossProblemNote; newCard: HeuristicRuleCard }> {
  const db = await openCrossNotesDB();

  return new Promise((resolve, reject) => {
    let isSettled = false;
    const safeReject = (err: Error) => {
      if (!isSettled) {
        isSettled = true;
        reject(err);
      }
    };

    const tx = db.transaction([STORE_CROSS_NOTES], 'readwrite');
    const store = tx.objectStore(STORE_CROSS_NOTES);

    let resultPayload: { updatedNote: CrossProblemNote; newCard: HeuristicRuleCard } | null = null;

    tx.onerror = () => {
      safeReject(tx.error || new Error('カードの追加トランザクションに失敗しました'));
    };

    tx.onabort = () => {
      safeReject(new Error('カード追加トランザクションが中断されました'));
    };

    tx.oncomplete = () => {
      if (!isSettled && resultPayload) {
        isSettled = true;
        resolve(resultPayload);
      }
    };

    // 1. IndexedDBから全ノートの最新データを取得して全カードIDを収集
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const allNotes = (getAllReq.result as CrossProblemNote[]) || [];
      const targetNote = allNotes.find((n) => n.id === noteId);

      if (!targetNote) {
        tx.abort();
        safeReject(new Error(`指定されたまとめノートが見つかりません: ID=${noteId}`));
        return;
      }

      // 全ノートに含まれるすべてのカードIDを収集
      const allCardIds = new Set<string>();
      for (const note of allNotes) {
        if (Array.isArray(note.cards)) {
          for (const card of note.cards) {
            if (card && card.id) {
              allCardIds.add(card.id);
            }
          }
        }
      }

      // 重複のないカードIDを発行
      let newCardId: string;
      try {
        newCardId = generateHeuristicCardId(allCardIds);
      } catch (err: any) {
        tx.abort();
        safeReject(err);
        return;
      }

      const now = new Date().toISOString();
      const existingCards = Array.isArray(targetNote.cards) ? targetNote.cards : [];

      // 順序の決定（指定がない場合は末尾）
      const order =
        typeof cardInput.order === 'number'
          ? cardInput.order
          : existingCards.length > 0
          ? Math.max(...existingCards.map((c) => c.order ?? 0)) + 1
          : 0;

      const newCard: HeuristicRuleCard = {
        id: newCardId,
        noteId,
        title: cardInput.title ? cardInput.title.trim() : '無題の経験則',
        content: cardInput.content || '',
        themeId: cardInput.themeId ?? null,
        relatedProblemIds: Array.isArray(cardInput.relatedProblemIds) ? [...cardInput.relatedProblemIds] : [],
        order,
        createdAt: now,
        updatedAt: now,
      };

      const updatedCards = [...existingCards, newCard];
      const updatedNote: CrossProblemNote = {
        ...targetNote,
        cards: updatedCards,
        updatedAt: now,
        attachedFile: null,
        chatHistory: Array.isArray(targetNote.chatHistory)
          ? targetNote.chatHistory.map((c) => (c ? (c.attachedFile ? { ...c, attachedFile: null } : c) : c))
          : [],
      };

      // 対象ノートのみを更新
      store.put(updatedNote);
      resultPayload = { updatedNote, newCard };
    };

    getAllReq.onerror = () => {
      tx.abort();
      safeReject(getAllReq.error || new Error('ノートデータの読み込みに失敗しました'));
    };
  });
}

/**
 * 単一カードの更新（変更可能フィールドの制限・最新データ基準）
 * - id, noteId, createdAt は絶対に変更不可（作成時の値を厳格保持）
 * - title, content, themeId, relatedProblemIds, order のみ更新可能
 * - 対象ノートのみを更新し、他のノートには一切手を加えない
 */
export async function updateCardInCrossNote(
  noteId: string,
  cardId: string,
  updates: UpdateHeuristicRuleCardInput
): Promise<{ updatedNote: CrossProblemNote; updatedCard: HeuristicRuleCard }> {
  const db = await openCrossNotesDB();

  return new Promise((resolve, reject) => {
    let isSettled = false;
    const safeReject = (err: Error) => {
      if (!isSettled) {
        isSettled = true;
        reject(err);
      }
    };

    const tx = db.transaction([STORE_CROSS_NOTES], 'readwrite');
    const store = tx.objectStore(STORE_CROSS_NOTES);

    let resultPayload: { updatedNote: CrossProblemNote; updatedCard: HeuristicRuleCard } | null = null;

    tx.onerror = () => {
      safeReject(tx.error || new Error('カード更新トランザクションに失敗しました'));
    };

    tx.onabort = () => {
      safeReject(new Error('カード更新トランザクションが中断されました'));
    };

    tx.oncomplete = () => {
      if (!isSettled && resultPayload) {
        isSettled = true;
        resolve(resultPayload);
      }
    };

    // 最新の対象ノートを取得
    const getReq = store.get(noteId);
    getReq.onsuccess = () => {
      const targetNote = getReq.result as CrossProblemNote | undefined;
      if (!targetNote) {
        tx.abort();
        safeReject(new Error(`指定されたまとめノートが見つかりません: ID=${noteId}`));
        return;
      }

      const existingCards = Array.isArray(targetNote.cards) ? targetNote.cards : [];
      const targetCard = existingCards.find((c) => c.id === cardId);

      if (!targetCard) {
        tx.abort();
        safeReject(new Error(`指定されたカードが見つかりません: ID=${cardId}`));
        return;
      }

      const now = new Date().toISOString();

      // 変更可能フィールドのみを厳格に適用（id, noteId, createdAt は不変）
      const updatedCard: HeuristicRuleCard = {
        ...targetCard,
        id: targetCard.id, // 固定
        noteId: targetCard.noteId, // 固定
        createdAt: targetCard.createdAt, // 固定
        title: typeof updates.title === 'string' ? updates.title.trim() : targetCard.title,
        content: typeof updates.content === 'string' ? updates.content : targetCard.content,
        themeId: updates.themeId !== undefined ? updates.themeId : targetCard.themeId,
        relatedProblemIds: Array.isArray(updates.relatedProblemIds)
          ? [...updates.relatedProblemIds]
          : targetCard.relatedProblemIds,
        order: typeof updates.order === 'number' ? updates.order : targetCard.order,
        updatedAt: now,
      };

      const updatedCards = existingCards.map((c) => (c.id === cardId ? updatedCard : c));
      const updatedNote: CrossProblemNote = {
        ...targetNote,
        cards: updatedCards,
        updatedAt: now,
        attachedFile: null,
        chatHistory: Array.isArray(targetNote.chatHistory)
          ? targetNote.chatHistory.map((c) => (c ? (c.attachedFile ? { ...c, attachedFile: null } : c) : c))
          : [],
      };

      store.put(updatedNote);
      resultPayload = { updatedNote, updatedCard };
    };

    getReq.onerror = () => {
      tx.abort();
      safeReject(getReq.error || new Error('ノートの取得に失敗しました'));
    };
  });
}

/**
 * 単一カードの削除（他ノート非変更・孤児参照許容）
 * - 対象ノートからのみ該当カードを除去
 * - 他ノートのデータには一切アクセス・変更しない
 * - カードが0件になった場合は cards プロパティ自体を除去し、不要な空配列をDBに残さない
 */
export async function deleteCardFromCrossNote(
  noteId: string,
  cardId: string
): Promise<{ updatedNote: CrossProblemNote; deletedCardId: string }> {
  const db = await openCrossNotesDB();

  return new Promise((resolve, reject) => {
    let isSettled = false;
    const safeReject = (err: Error) => {
      if (!isSettled) {
        isSettled = true;
        reject(err);
      }
    };

    const tx = db.transaction([STORE_CROSS_NOTES], 'readwrite');
    const store = tx.objectStore(STORE_CROSS_NOTES);

    let resultPayload: { updatedNote: CrossProblemNote; deletedCardId: string } | null = null;

    tx.onerror = () => {
      safeReject(tx.error || new Error('カード削除トランザクションに失敗しました'));
    };

    tx.onabort = () => {
      safeReject(new Error('カード削除トランザクションが中断されました'));
    };

    tx.oncomplete = () => {
      if (!isSettled && resultPayload) {
        isSettled = true;
        resolve(resultPayload);
      }
    };

    const getReq = store.get(noteId);
    getReq.onsuccess = () => {
      const targetNote = getReq.result as CrossProblemNote | undefined;
      if (!targetNote) {
        tx.abort();
        safeReject(new Error(`指定されたまとめノートが見つかりません: ID=${noteId}`));
        return;
      }

      const existingCards = Array.isArray(targetNote.cards) ? targetNote.cards : [];
      const cardExists = existingCards.some((c) => c.id === cardId);

      if (!cardExists) {
        tx.abort();
        safeReject(new Error(`削除対象のカードが見つかりません: ID=${cardId}`));
        return;
      }

      const targetCard = existingCards.find((c) => c.id === cardId);
      const remainingCards = existingCards.filter((c) => c.id !== cardId);
      const remainingHashes = (targetNote.convertedBulletHashes || []).filter(
        (h) => !targetCard?.sourceBulletHash || h !== targetCard.sourceBulletHash
      );
      const now = new Date().toISOString();

      const updatedNote: CrossProblemNote = {
        ...targetNote,
        convertedBulletHashes: remainingHashes,
        updatedAt: now,
        attachedFile: null,
        chatHistory: Array.isArray(targetNote.chatHistory)
          ? targetNote.chatHistory.map((c) => (c ? (c.attachedFile ? { ...c, attachedFile: null } : c) : c))
          : [],
      };

      if (remainingCards.length > 0) {
        updatedNote.cards = remainingCards;
      } else {
        // カードが0件になった場合は cards プロパティ自体を除去し、不要なキーを永続化しない
        delete updatedNote.cards;
      }

      store.put(updatedNote);
      resultPayload = { updatedNote, deletedCardId: cardId };
    };

    getReq.onerror = () => {
      tx.abort();
      safeReject(getReq.error || new Error('ノートの取得に失敗しました'));
    };
  });
}


