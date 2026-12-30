import { useCallback, useEffect, useRef } from 'react';
import {
  fetchCfAgentInboxFile,
  fetchCfPatrolFile,
  fetchCfPatrolMeta,
  getStoredCfSyncKey,
  getSyncBackend,
  markCfAgentInboxFileAsSynced,
  markCfPatrolFileAsSynced,
} from '../lib/cloudflareSync';
import {
  mergeAgentInboxDocs,
  sanitizeAgentInboxDoc,
  type AgentInboxDoc,
} from '../lib/agentInbox';
import {
  mergeMusePatrolDocs,
  sanitizeMusePatrolDoc,
  type MusePatrolDoc,
} from '../lib/musePatrol';

/**
 * Museからのものだけ直通（巡回ファイルの自動取り込み）。
 *
 * 講評・日記・トーク返信・ノート提案・付箋メモ返信と、エージェントの
 * 提案受け口（agent_inbox.json v368〜）は、ユーザーが同期ボタンを
 * 押さなくても届くように、この2ファイルだけを自動で取り込む。
 * 他のデータ（問題・記録・ノート本体）の同期は今まで通り
 * 手動／自動送信のまま変えない。
 *
 * トリガー:
 * - アプリ起動時
 * - 画面に戻った時（visibilitychange で visible / window focus）
 * - Museタブを開いた時（museTabActive が true になった時）
 * - アプリ表示中は2分ごとの軽い確認（印だけ見て、変わった時だけ本文取得）
 *
 * 取り込みは既存の mergeMusePatrolDocs で合体するので、ユーザーが書いた
 * トーク・既読・提案の承認/却下は消えない。オフラインや失敗時は静かに
 * 次回へ回し、エラー表示は出さない。
 *
 * 同期先が Cloudflare の時だけ動く（本線）。Gist の時は従来通り手動。
 */

const DIRECT_PULL_HASH_STORAGE_KEY = 'science_patrol_direct_hash';
const AGENT_INBOX_HASH_STORAGE_KEY = 'science_agent_inbox_direct_hash';
const DIRECT_PULL_INTERVAL_MS = 2 * 60 * 1000;

export interface UsePatrolDirectPullOptions {
  /** 現在の巡回ドキュメント（合体の相手） */
  doc: MusePatrolDoc | null;
  /** 合体結果で置き換える（useMusePatrol.replaceDoc） */
  replaceDoc: (next: MusePatrolDoc | null) => void;
  /** 現在の提案受け口ドキュメント（合体の相手。v368〜） */
  agentInboxDoc?: AgentInboxDoc | null;
  /** 合体結果で置き換える（useAgentInbox.replaceInboxDoc） */
  replaceAgentInboxDoc?: (next: AgentInboxDoc | null) => void;
  /** Museタブが開いているか（開いた瞬間に確認する） */
  museTabActive: boolean;
}

function loadStoredHash(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storeHash(key: string, hash: string): void {
  try {
    localStorage.setItem(key, hash);
  } catch {}
}

export function usePatrolDirectPull(options: UsePatrolDirectPullOptions): void {
  const docRef = useRef(options.doc);
  docRef.current = options.doc;
  const replaceDocRef = useRef(options.replaceDoc);
  replaceDocRef.current = options.replaceDoc;
  const agentInboxDocRef = useRef(options.agentInboxDoc ?? null);
  agentInboxDocRef.current = options.agentInboxDoc ?? null;
  const replaceAgentInboxDocRef = useRef(options.replaceAgentInboxDoc);
  replaceAgentInboxDocRef.current = options.replaceAgentInboxDoc;
  const inFlightRef = useRef(false);
  const lastHashRef = useRef<string | null>(loadStoredHash(DIRECT_PULL_HASH_STORAGE_KEY));
  const lastAgentInboxHashRef = useRef<string | null>(
    loadStoredHash(AGENT_INBOX_HASH_STORAGE_KEY)
  );

  const check = useCallback(async () => {
    if (inFlightRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (getSyncBackend() !== 'cloudflare') return;
    const key = getStoredCfSyncKey();
    if (!key) return;
    inFlightRef.current = true;
    try {
      const meta = await fetchCfPatrolMeta(key);
      if (meta.exists && meta.hash && meta.hash !== lastHashRef.current) {
        const text = await fetchCfPatrolFile(key);
        if (text) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
          const cloudDoc = parsed ? sanitizeMusePatrolDoc(parsed) : null;
          if (cloudDoc) {
            const merged = mergeMusePatrolDocs(docRef.current, cloudDoc);
            // お返し送信の停止（v274）: 合体結果がクラウド実物と同じなら印を
            // 記録して、次の送信で巡回ファイル丸ごとを送り返さない。端末側の
            // 未送信分が混ざってクラウドと違う時は記録されず、その分は送れる。
            markCfPatrolFileAsSynced(merged, cloudDoc);
            // 印は取り込みが終わってから覚える（失敗したら次回また取りに行く）
            lastHashRef.current = meta.hash;
            storeHash(DIRECT_PULL_HASH_STORAGE_KEY, meta.hash);
            if (merged) replaceDocRef.current(merged);
          }
        }
      }
      // 提案受け口（agent_inbox.json）も同じ直通で取り込む（v368〜）
      const aiMeta = meta.agentInbox;
      if (
        aiMeta?.exists &&
        aiMeta.hash &&
        aiMeta.hash !== lastAgentInboxHashRef.current &&
        replaceAgentInboxDocRef.current
      ) {
        const text = await fetchCfAgentInboxFile(key);
        if (text) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
          const cloudDoc = parsed ? sanitizeAgentInboxDoc(parsed) : null;
          if (cloudDoc) {
            const merged = mergeAgentInboxDocs(agentInboxDocRef.current, cloudDoc);
            markCfAgentInboxFileAsSynced(merged, cloudDoc);
            lastAgentInboxHashRef.current = aiMeta.hash;
            storeHash(AGENT_INBOX_HASH_STORAGE_KEY, aiMeta.hash);
            if (merged) replaceAgentInboxDocRef.current(merged);
          }
        }
      }
    } catch {
      // オフライン・合言葉未登録など。静かに次回へ回す（表示は出さない）
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  // 起動時＋画面に戻った時＋表示中の2分ごと
  useEffect(() => {
    void check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    const onFocus = () => void check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => void check(), DIRECT_PULL_INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [check]);

  // Museタブを開いた時
  const museTabActive = options.museTabActive;
  useEffect(() => {
    if (museTabActive) void check();
  }, [museTabActive, check]);
}
