import { useEffect, useRef } from 'react';
import { subscribeDexieCollection } from '../lib/dexieCollection';

/**
 * Dexie 移行（dexieCollection.ts）が完了したら、最新JSONで状態を追随させるためのフック。
 *
 * 対象コレクションの初期表示は従来どおり同期読み（旧データ）で即座に出る。
 * 移行の検証が終わって新側の内容が確定した時点でだけ通知が来るので、
 * その内容で状態を差し替える（内容が同じなら apply 側で同一判定して何もしないこと）。
 * 移行に失敗した場合は通知自体が来ず、旧データのまま動き続ける。
 *
 * v95: 適用済みのJSONと同一の通知は、このフック側でも受け付けない（二重ガード）。
 * dexieCollection 側の通知重複防止と合わせて、通知→setState→保存→再通知の
 * ような更新連鎖が構造的に起きないようにする。
 */
export function useDexieHydration(key: string, apply: (json: string) => void): void {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const lastAppliedJsonRef = useRef<string | null>(null);
  useEffect(() => {
    lastAppliedJsonRef.current = null;
    return subscribeDexieCollection(key, (json) => {
      if (lastAppliedJsonRef.current === json) return;
      lastAppliedJsonRef.current = json;
      applyRef.current(json);
    });
  }, [key]);
}
