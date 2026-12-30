/** 添削記録（AI添削の保存: 15・20分メモ演習／本番セット）の状態と保存を1か所に集めたフック
 * （v151で App.tsx から切り出し。Issue #26 第3段-2）。
 * 状態・Dexie 移行後の読み直し・保存（失敗時は通知＋控えからの再保存）のみを持ち、
 * 写真アップロードや同期マージの適用といった他領域と絡む処理は App 側に残す。
 * 初期値・保存の書き方・順番は App.tsx 時代と完全に同一。 */
import { useEffect, useRef, useState } from 'react';
import type { CorrectionRecord } from '../types';
import {
  CORRECTION_RECORDS_STORAGE_KEY,
  loadCorrectionRecords,
  saveCorrectionRecords,
} from '../lib/correctionStorage';
import { notifySaveFailure } from '../lib/saveNotice';
import { useDexieHydration } from './useDexieHydration';

export function useCorrectionRecords() {
  // 7b. Correction Records (AI添削の保存: 15・20分メモ演習)
  const [correctionRecords, setCorrectionRecords] = useState<CorrectionRecord[]>(() => loadCorrectionRecords());

  // Dexie 移行（v94〜）が完了したら新側の内容へ追随する（失敗時は通知が来ず旧のまま動く）
  useDexieHydration(CORRECTION_RECORDS_STORAGE_KEY, () => {
    const next = loadCorrectionRecords();
    setCorrectionRecords((prev) =>
      JSON.stringify(prev) === JSON.stringify(next) ? prev : next
    );
  });

  const correctionRecordsRef = useRef<CorrectionRecord[]>(correctionRecords);
  correctionRecordsRef.current = correctionRecords;

  useEffect(() => {
    const ok = saveCorrectionRecords(correctionRecords);
    if (!ok) {
      notifySaveFailure('添削記録の保存', async () =>
        saveCorrectionRecords(correctionRecordsRef.current)
      );
    }
  }, [correctionRecords]);

  return { correctionRecords, setCorrectionRecords, correctionRecordsRef };
}
