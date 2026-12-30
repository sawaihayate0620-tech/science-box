/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CorrectionMediaRef,
  CorrectionMediaStatus,
  CorrectionSaveResult,
  CorrectionRecord,
  FilePayload,
  MathProblem,
} from '../types';
import {
  compressMemoPhoto,
  estimateDataUrlByteSize,
  extractImageFileFromClipboard,
} from '../lib/imageUtils';
import {
  createCorrectionRecordId,
  extractExamScoreDetail,
  getCorrectionMediaFileName,
  parseCorrectionText,
} from '../lib/correctionStorage';
import {
  buildExamBatchPreview,
  ExamIntakeKind,
  mergeParsedIntoExamRecord,
  mergeParsedIntoMemoRecord,
  mergeParsedIntoSingleRecord,
  summarizeExamImport,
} from '../lib/examSetUtils';
import {
  resolveIntakeDriveUrl,
} from '../lib/originalsDrive';
import { dedupeNewPhotos } from '../lib/photoDedupe';
import {
  DriveUrlField,
  PhotoOriginalsShare,
  usePhotoOriginals,
} from './DriveOriginalsSection';
import {
  EXAM_GRADING_API_DAILY_LIMIT,
  loadExamApiUsageToday,
  loadExamGradingApiKey,
  runExamApiGrading,
} from '../lib/examGradingApi';
import { ApiKeySettingsGuide } from './ApiKeySettings';

export interface ExamSetImportInfo {
  scored: { problemId: string; score: number }[];
  unscoredProblemIds: string[];
  record: CorrectionRecord;
}

interface ExamSetIntakeModalProps {
  isOpen: boolean;
  problems: MathProblem[];
  /** セッションの5問（第N問 → 問題の対応付けに使う） */
  problemIds: string[];
  /** このセッションの既存レコード（未取り込みなら null）。取り込みはここへマージされる */
  existingRecord: CorrectionRecord | null;
  /** メモ評価を分けて保存する場合の、メモの保管庫側の既存レコード（あれば） */
  existingMemoRecord?: CorrectionRecord | null;
  /** メモ評価の分離保存: メモレコード（写真つき）と、本番側のリンク用レコードを一緒に保存する */
  onSaveMemoIntake?: (
    memoRecord: CorrectionRecord,
    photos: FilePayload[],
    examRecord: CorrectionRecord
  ) => Promise<CorrectionSaveResult>;
  /** モーダルのタイトル（例: メモ評価を取り込む / 第3問の採点を取り込む / 全体講評を取り込む） */
  intakeLabel: string;
  /** 写真欄の見出し（例: メモの写真 / 第3問の答案の写真） */
  photoLabel: string;
  /** 取り込み種別（メモ評価／採点／全体講評を別枠に保存するために使う。既定は mixed） */
  intakeKind?: ExamIntakeKind;
  /** 採点取り込みの対象問題（答案写真に付ける） */
  targetProblemId?: string;
  /** APIで直接メモ評価／採点する入口から開いた場合 true（v293）。写真を選んで送信すると返信が貼り付け欄に入る */
  apiMode?: boolean;
  /** v332: 最初から写真欄に入れておく画像 (手書きメモ・答案)。消すこともできる */
  initialPhotos?: { photo: FilePayload; problemId?: string }[];
  /** 取り込み済みメモ評価の本文（API採点で方針との一致を見る材料） */
  memoEvalText?: string;
  onClose: () => void;
  onSave: (record: CorrectionRecord, photos: FilePayload[]) => Promise<CorrectionSaveResult>;
  /** 既存レコードの写真の読み込み（メディアファイルは上書き形式のため、蓄積には全量が必要） */
  onLoadExistingPhotos?: (record: CorrectionRecord) => Promise<FilePayload[] | null>;
  /** 保存完了後の通知（復習への自動追加などに使う） */
  onImported?: (info: ExamSetImportInfo) => void;
  /** 単問演習用。未指定は本番セット */
  variant?: 'exam' | 'single';
  /** 単問保管庫の取り込み直しで、メモ評価／答案採点／自動判定を選べるようにする */
  allowSingleKindSelect?: boolean;
}

const MEDIA_RESULT_LABEL: Record<CorrectionMediaStatus, string> = {
  none: '保存しました（写真なし）',
  synced: '保存しました。写真はクラウド（Gist）に保存済みです',
  'local-only': '保存しました。写真はこの端末のみに保存されています（Gist未接続）',
  failed: 'テキストは保存しましたが、写真のクラウド保存に失敗しました（この端末には残っています）',
  'failed-lost': 'テキストは保存しましたが、写真は保存できませんでした（この端末にも残っていません）。写真を選び直して取り込み直してください',
};

export const ExamSetIntakeModal: React.FC<ExamSetIntakeModalProps> = ({
  isOpen,
  problems,
  problemIds,
  existingRecord,
  existingMemoRecord,
  onSaveMemoIntake,
  intakeLabel,
  photoLabel,
  intakeKind = 'mixed',
  targetProblemId,
  apiMode = false,
  initialPhotos,
  memoEvalText,
  onClose,
  onSave,
  onLoadExistingPhotos,
  onImported,
  variant = 'exam',
  allowSingleKindSelect = false,
}) => {
  const isSingle = variant === 'single';
  const [singleKindChoice, setSingleKindChoice] = useState<'memo' | 'grading' | 'mixed'>(
    intakeKind === 'memo' ? 'memo' : intakeKind === 'grading' ? 'grading' : 'mixed'
  );
  const effectiveIntakeKind: ExamIntakeKind = isSingle && allowSingleKindSelect ? singleKindChoice : intakeKind;
  const [rawText, setRawText] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [photos, setPhotos] = useState<FilePayload[]>([]);
  // 写真ごとの割り当て先問題ID（photos と同じ並び。一括取り込みで問題ごとに選ぶ）
  const [photoProblemIds, setPhotoProblemIds] = useState<(string | undefined)[]>([]);
  // 圧縮前の原本 File（共有シートで原寸を送るために保持。写真と同じ順番・件数）
  const { originalFiles, addOriginals, removeOriginalAt, resetOriginals } = usePhotoOriginals();
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // API直接採点（v293）: キーは端末内のみ。送信中は経過秒を出す。
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiUsageToday, setApiUsageToday] = useState(0);
  const [isApiSending, setIsApiSending] = useState(false);
  const [apiElapsedSec, setApiElapsedSec] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiDone, setApiDone] = useState(false);
  const [savedStatus, setSavedStatus] = useState<CorrectionMediaStatus | null>(null);
  const [savedMediaError, setSavedMediaError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const batchFileInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // v342: 初期化は開いた瞬間だけ (保存・同期で記録が変わっても入力を消さない)
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened) {
      setRawText('');
      setDriveUrl(resolveIntakeDriveUrl(existingRecord?.driveUrl));
      setPhotos(initialPhotos ? initialPhotos.map((x) => x.photo) : []);
      setPhotoProblemIds(initialPhotos ? initialPhotos.map((x) => x.problemId) : []);
      resetOriginals();
      setIsCompressing(false);
      setIsSaving(false);
      setSavedStatus(null);
      setSavedMediaError(null);
      setError(null);
      setHasApiKey(!!loadExamGradingApiKey());
      setApiUsageToday(loadExamApiUsageToday());
      setIsApiSending(false);
      setApiElapsedSec(0);
      setApiError(null);
      setApiDone(false);
      setSingleKindChoice(intakeKind === 'memo' ? 'memo' : intakeKind === 'grading' ? 'grading' : 'mixed');
      setTimeout(() => textareaRef.current?.focus(), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    problems.forEach((p) => map.set(p.id, p.title || '（無題の問題）'));
    return map;
  }, [problems]);

  const preview = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseCorrectionText(rawText, problemIds, isSingle ? 'single' : 'exam-set');
  }, [rawText, problemIds, isSingle]);

  // 保存前に「何点として読み取ったか」を見せるための内訳（元の表記と換算値）
  const scoreDetails = useMemo(() => {
    if (!preview) return [];
    return preview.sections.map((s) => ({
      problemId: s.problemId,
      detail: extractExamScoreDetail(`${s.transcription || ''}\n${s.body || ''}`),
    }));
  }, [preview]);

  const isBatch = intakeKind === 'grading-batch';
  const batchPreview = useMemo(() => {
    if (!preview || !isBatch) return null;
    return buildExamBatchPreview(preview, problemIds);
  }, [preview, isBatch, problemIds]);

  const unscoredNumbers = useMemo(() => {
    if (!preview || (effectiveIntakeKind !== 'grading' && effectiveIntakeKind !== 'grading-batch' && (effectiveIntakeKind !== 'mixed' || isSingle))) return [];
    return scoreDetails
      .filter((d) => !d.detail)
      .map((d) => problemIds.indexOf(d.problemId) + 1)
      .filter((n) => n >= 1);
  }, [preview, scoreDetails, effectiveIntakeKind, problemIds, isSingle]);

  const trimmedDriveUrl = driveUrl.trim();
  const driveUrlValid = trimmedDriveUrl === '' || /^https?:\/\//i.test(trimmedDriveUrl);

  // v343: 管理画面でキーを設定して戻ったら、開き直さずに送信できるよう再確認する
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setHasApiKey(!!loadExamGradingApiKey()), 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isApiSending) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setApiElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isApiSending]);

  // v342: 送信中・保存中は閉じられない (二重送信・返信の混入を防ぐ)
  const busy = isApiSending || isSaving || isCompressing;
  const requestClose = () => { if (!busy) onClose(); };

  if (!isOpen) return null;

  const attachFiles = async (files: FileList | File[], problemId?: string) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    setIsCompressing(true);
    setError(null);
    try {
      const compressed: FilePayload[] = [];
      for (const f of list) {
        compressed.push(await compressMemoPhoto(f, f.name || 'photo.jpg'));
      }
      addOriginals(list);
      setPhotos((prev) => [...prev, ...compressed]);
      setPhotoProblemIds((prev) => [...prev, ...compressed.map(() => problemId)]);
    } catch {
      setError('写真の読み込み・圧縮に失敗しました。別の写真で試してください。');
    } finally {
      setIsCompressing(false);
    }
  };


  /** APIで直接メモ評価／採点し、返信を貼り付け欄へ入れる（プレビュー確認→保存は従来通り）。 */
  const handleApiSend = async () => {
    if (isApiSending || isSaving || savedStatus !== null) return;
    const apiKey = loadExamGradingApiKey();
    if (!apiKey) {
      setApiError('添削専用プロジェクトのAPIキーが未設定です。管理画面の「APIキー」欄（Math Grading用）で設定してください。');
      return;
    }
    if (photos.length === 0) {
      setApiError(
        effectiveIntakeKind === 'memo'
          ? 'メモの写真を選んでから送信してください。'
          : '答案写真を選んでから送信してください（問題ごとに分けて選ぶと対応が確実です）。'
      );
      return;
    }
    const selectedProblems = problemIds
      .map((id) => problems.find((p) => p.id === id))
      .filter((p): p is MathProblem => !!p);
    if (selectedProblems.length !== problemIds.length) {
      setApiError('問題の一部が見つからないため送信を止めました。演習画面で問題がそろっているか確認してください。');
      return;
    }
    setIsApiSending(true);
    setApiElapsedSec(0);
    setApiError(null);
    setApiDone(false);
    try {
      const text = await runExamApiGrading(apiKey, {
        kind: effectiveIntakeKind === 'memo' ? 'memo' : 'grading-batch',
        problems: selectedProblems,
        photos: photos.map((photo, i) => ({ photo, problemId: photoProblemIds[i] })),
        memoEvalText,
        variant,
      });
      setRawText(text);
      setApiDone(true);
    } catch (e) {
      setApiError(e instanceof Error ? e.message : '採点に失敗しました。従来のコピー往復でも進められます。');
    } finally {
      setIsApiSending(false);
      setApiUsageToday(loadExamApiUsageToday());
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (isApiSending || isSaving) return;
    const file = extractImageFileFromClipboard(e);
    if (file) {
      e.preventDefault();
      void attachFiles([file]);
    }
  };

  /**
   * メモ評価の取り込みは、本番レコードではなくメモの保管庫側の別レコードへ保存する
   * （2026-11-22 ユーザー決定: 案1）。本番側にはリンク（memoRecordId）だけを置く。
   * 写真もメモレコードのメディアファイルへ入る。
   */
  const handleSaveMemoSplit = async (text: string): Promise<void> => {
    const now = new Date().toISOString();
    const parsed = parseCorrectionText(text, problemIds, 'exam-set');
    const examId = existingRecord?.id ?? createCorrectionRecordId();
    const memoBase = mergeParsedIntoMemoRecord(
      existingMemoRecord ?? null,
      examId,
      problemIds,
      parsed,
      text,
      now
    );

    // 写真はメモレコード単位のメディアファイル（上書き形式）に蓄積する。
    // 既存分が読めない場合は上書きで失う恐れがあるので保存を中止する（fail-closed）。
    let existingPhotos: FilePayload[] | null = null;
    if (existingMemoRecord && existingMemoRecord.media.length > 0) {
      existingPhotos = onLoadExistingPhotos ? await onLoadExistingPhotos(existingMemoRecord) : null;
      if (!existingPhotos) {
        setError('既存のメモ写真を読み込めなかったため、保存を中止しました。通信状態を確認して、もう一度お試しください。');
        setIsSaving(false);
        return;
      }
    }
    // v343: 既に保存済みの手書き画像と同じものは追加しない
    const newPhotos = dedupeNewPhotos(existingPhotos ?? [], photos).photos;
    const allPhotos: FilePayload[] = [...(existingPhotos ?? []), ...newPhotos];
    const mediaFileName = getCorrectionMediaFileName(memoBase.id);
    const existingCount = existingPhotos ? existingPhotos.length : 0;
    const mediaRefs: CorrectionMediaRef[] = allPhotos.map((p, i) => {
      if (i < existingCount && existingMemoRecord?.media[i]) {
        return { ...existingMemoRecord.media[i], gistFileName: mediaFileName };
      }
      if (i < existingCount) {
        return { gistFileName: mediaFileName, name: p.name, byteSize: estimateDataUrlByteSize(p.data) };
      }
      return {
        gistFileName: mediaFileName,
        name: p.name,
        byteSize: estimateDataUrlByteSize(p.data),
        group: 'memo' as const,
        ...(photoLabel ? { label: photoLabel } : {}),
      };
    });
    const memoRecord: CorrectionRecord = {
      ...memoBase,
      media: mediaRefs,
      mediaStatus:
        newPhotos.length > 0
          ? 'local-only'
          : existingMemoRecord
            ? existingMemoRecord.mediaStatus
            : allPhotos.length > 0
              ? 'local-only'
              : 'none',
      driveUrl:
        driveUrlValid && trimmedDriveUrl
          ? trimmedDriveUrl
          : (existingMemoRecord?.driveUrl ?? existingRecord?.driveUrl),
    };
    const examRecord: CorrectionRecord = existingRecord
      ? { ...existingRecord, memoRecordId: memoRecord.id, updatedAt: now }
      : {
          id: examId,
          createdAt: now,
          updatedAt: now,
          kind: 'exam-set',
          problemIds: [...problemIds],
          rawText: '',
          sections: [],
          media: [],
          mediaStatus: 'none',
          memoRecordId: memoRecord.id,
        };
    const saveResult = await onSaveMemoIntake!(memoRecord, newPhotos.length > 0 ? allPhotos : [], examRecord);
    setSavedStatus(saveResult.status);
    setSavedMediaError(saveResult.mediaError ?? null);
    const info = summarizeExamImport(parsed);
    onImported?.({ ...info, record: examRecord });
  };

  const handleSave = async () => {
    const text = rawText.trim();
    if (!text || isSaving || isApiSending || savedStatus !== null) return;
    setIsSaving(true);
    setError(null);
    try {
      if (!isSingle && effectiveIntakeKind === 'memo' && onSaveMemoIntake) {
        await handleSaveMemoSplit(text);
        return;
      }
      const now = new Date().toISOString();
      const parsed = parseCorrectionText(text, problemIds, isSingle ? 'single' : 'exam-set');
      const merged = isSingle
        ? mergeParsedIntoSingleRecord(existingRecord, problemIds, parsed, text, now, effectiveIntakeKind)
        : mergeParsedIntoExamRecord(existingRecord, problemIds, parsed, text, now, effectiveIntakeKind);

      // 写真はレコード単位のメディアファイル（上書き形式）に保存されるため、
      // 蓄積するには既存分＋新規分を全量渡す必要がある。既存分が読めない場合は
      // 上書きで失う恐れがあるので保存を中止する（fail-closed）。
      let existingPhotos: FilePayload[] | null = null;
      if (existingRecord && existingRecord.media.length > 0) {
        existingPhotos = onLoadExistingPhotos ? await onLoadExistingPhotos(existingRecord) : null;
        if (!existingPhotos) {
          setError('既存の写真を読み込めなかったため、保存を中止しました。通信状態を確認して、もう一度お試しください。');
          setIsSaving(false);
          return;
        }
      }
      // v343: 既に保存済みの手書き画像と同じものは追加しない
      const deduped = dedupeNewPhotos(existingPhotos ?? [], photos);
      const newPhotos = deduped.photos;
      const newPhotoProblemIds = deduped.keptIndexes.map((i) => photoProblemIds[i]);
      const allPhotos: FilePayload[] = [...(existingPhotos ?? []), ...newPhotos];

      const mediaFileName = getCorrectionMediaFileName(merged.id);
      // 写真には取り込み種別を付けて、保管庫でメモと解答用紙が混ざらないようにする。
      // 既存分は今までの種別（media の並びと写真の並びは同じ順）を引き継ぐ。
      const photoGroup: CorrectionMediaRef['group'] =
        effectiveIntakeKind === 'memo'
          ? 'memo'
          : effectiveIntakeKind === 'grading' || effectiveIntakeKind === 'grading-batch'
            ? 'answer'
            : effectiveIntakeKind === 'overall'
              ? 'other'
              : undefined;
      const existingCount = existingPhotos ? existingPhotos.length : 0;
      const mediaRefs: CorrectionMediaRef[] = allPhotos.map((p, i) => {
        if (i < existingCount && existingRecord?.media[i]) {
          return { ...existingRecord.media[i], gistFileName: mediaFileName };
        }
        if (i < existingCount) {
          return { gistFileName: mediaFileName, name: p.name, byteSize: estimateDataUrlByteSize(p.data) };
        }
        const assignedProblemId = newPhotoProblemIds[i - existingCount] ?? targetProblemId;
        const assignedIndex = assignedProblemId ? problemIds.indexOf(assignedProblemId) : -1;
        const label =
          isBatch && assignedIndex >= 0 ? `第${assignedIndex + 1}問の答案写真` : photoLabel;
        return {
          gistFileName: mediaFileName,
          name: p.name,
          byteSize: estimateDataUrlByteSize(p.data),
          ...(photoGroup ? { group: photoGroup } : {}),
          ...(label ? { label } : {}),
          ...(assignedProblemId ? { problemId: assignedProblemId } : {}),
        };
      });
      const record: CorrectionRecord = {
        ...merged,
        media: mediaRefs,
        mediaStatus:
          newPhotos.length > 0 ? 'local-only' : existingRecord ? existingRecord.mediaStatus : allPhotos.length > 0 ? 'local-only' : 'none',
        driveUrl: driveUrlValid && trimmedDriveUrl ? trimmedDriveUrl : existingRecord?.driveUrl,
      };
      // 新規写真がある時だけアップロード対象として全量を渡す（なければメディアには触らない）
      const saveResult = await onSave(record, newPhotos.length > 0 ? allPhotos : []);
      setSavedStatus(saveResult.status);
      setSavedMediaError(saveResult.mediaError ?? null);
      const info = summarizeExamImport(parsed);
      onImported?.({ ...info, record: { ...record, mediaStatus: saveResult.status } });
    } catch {
      setError('保存に失敗しました。もう一度お試しください。');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-6"
      onClick={requestClose}
    >
      <div
        className="bg-white w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onPaste={handlePaste}
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 bg-rose-600 text-white shrink-0">
          <div className="min-w-0">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <ClipboardPaste className="w-4 h-4 shrink-0" />
              <span>{intakeLabel}</span>
            </div>
            <div className="text-[11px] text-rose-100 mt-0.5 truncate">
              {apiMode
                ? '写真を選んでAPIへ送ると、返信が下の欄に入ります。プレビューを確認して保存してください'
                : 'AI Studioの返信を貼ると、この回の記録へ追加・更新して保存します（1回分＝1記録）'}
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="p-2 rounded-xl hover:bg-white/15 transition-colors cursor-pointer shrink-0"
            aria-label="閉じる"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Target problems */}
          <div className="space-y-1.5">
            <div className="text-xs font-black text-slate-700">対象の問題（第N問の順番）</div>
            {problemIds.length > 0 ? (
              <ol className="space-y-1">
                {problemIds.map((id, i) => (
                  <li key={id} className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 truncate">
                    第{i + 1}問: {titleById.get(id) || '（削除された問題）'}
                  </li>
                ))}
              </ol>
            ) : (
              <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                演習セットの問題が選択されていません。先に問題を選んでから取り込んでください。
              </div>
            )}
          </div>

          {/* API直接採点（v293） */}
          {apiMode && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/60 px-3 py-3" data-testid="exam-api-panel">
              <div className="text-xs font-black text-slate-800">
                {effectiveIntakeKind === 'memo' ? 'APIでメモ評価する' : 'APIで採点する'}
                <span className="ml-2 text-[10px] font-bold text-slate-500">
                  今日の使用 {apiUsageToday} / {EXAM_GRADING_API_DAILY_LIMIT}回（目安・太平洋時間0時リセット）
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                下で{effectiveIntakeKind === 'memo' ? 'メモ' : '答案'}写真を選んでから送信してください。指示文と問題データはアプリから自動で送ります。
                無料枠では送った内容がGoogleの製品改善に使われる条件が付きます。
              </p>
              {!hasApiKey ? (
                <div className="space-y-1.5" data-testid="exam-api-key-guide">
                  <p className="text-[11px] font-black text-slate-700">
                    添削専用プロジェクトのAPIキーが未設定です
                  </p>
                  <p className="text-[11px] text-slate-500">
                    キーの設定は管理画面の「APIキー」欄（Math Grading用）に一本化しました。キーはこの端末の中だけに保存されます。
                  </p>
                  <ApiKeySettingsGuide label="管理画面で設定する" />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleApiSend()}
                    disabled={isApiSending || isSaving || isCompressing || savedStatus !== null}
                    data-testid="exam-api-send"
                    className="px-4 py-2.5 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
                  >
                    {isApiSending && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {isApiSending
                        ? `${effectiveIntakeKind === 'memo' ? '評価中' : '採点中'}… ${apiElapsedSec}秒`
                        : effectiveIntakeKind === 'memo'
                          ? 'APIでメモ評価する'
                          : 'APIで採点する'}
                    </span>
                  </button>
                  <ApiKeySettingsGuide label="キーの貼り替えは管理画面で" />
                </div>
              )}
              {apiDone && !apiError && (
                <div className="text-[11px] font-bold text-emerald-700">
                  返信を受け取りました。下のプレビューを確認して「取り込んで保存する」を押してください。
                </div>
              )}
              {apiError && (
                <div className="text-[11px] font-bold text-rose-700 bg-white border border-rose-200 rounded-lg px-2.5 py-2" data-testid="exam-api-error">
                  {apiError}
                </div>
              )}
            </div>
          )}

          {isSingle && allowSingleKindSelect && (
            <div className="space-y-1.5" data-testid="single-intake-kind-select">
              <div className="text-xs font-black text-slate-700">取り込む内容</div>
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['memo', 'メモ評価'],
                  ['grading', '答案採点'],
                  ['mixed', '自動判定'],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSingleKindChoice(value)}
                    data-testid={`single-intake-kind-${value}`}
                    className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-black cursor-pointer active:scale-95 ${
                      singleKindChoice === value
                        ? 'bg-violet-600 border-violet-600 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-violet-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                点数が読めない答案採点を取り込み直す時は「答案採点」を選んでください。メモ評価は消えません。
              </p>
            </div>
          )}

          {/* Paste area */}
          <div className="space-y-1.5">
            <label className="text-xs font-black text-slate-700" htmlFor="exam-set-paste-textarea">
              {apiMode ? 'APIの返信（手で直してもOK）' : 'AI Studioの返信を貼り付け'}
            </label>
            <textarea
              id="exam-set-paste-textarea"
              ref={textareaRef}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="## 第1問 …&#10;### 答案の書き起こし&#10;… の形式の返信をここに貼り付け"
              className="w-full h-44 rounded-xl border border-slate-300 focus:border-rose-500 focus:ring-2 focus:ring-rose-200 outline-none p-3 text-base sm:text-xs leading-relaxed resize-y"
              disabled={savedStatus !== null || isApiSending || isSaving}
            />
            {(effectiveIntakeKind === 'grading' || isBatch) && (
              <div className="text-[11px] text-slate-500">
                点数の推奨形式: 採点の先頭に「点数：X / 30」と書くと確実に読み取れます（「18/20点」「得点：18点（20点満点）」の形でも読み取ります）。
              </div>
            )}
            {preview && (
              <div className="text-[11px] font-bold text-rose-700">
                取り込みプレビュー: セクション {preview.sections.length}件
                {preview.overallText && effectiveIntakeKind === 'memo' ? (isSingle ? ' / メモ評価のまとめあり' : ' / メモ評価のまとめあり（メモの保管庫に分けて保存します）') : ''}
                {preview.overallText && effectiveIntakeKind === 'overall' ? ' / 全体講評として保存します' : ''}
                {preview.overallText && effectiveIntakeKind === 'mixed' ? ' / まとめ・講評あり' : ''}
                {preview.sections.map((s, i) =>
                  typeof s.score === 'number' ? (
                    <span key={i}> / 第{problemIds.indexOf(s.problemId) + 1}問 {s.score}点</span>
                  ) : null
                )}
                {preview.sections.some((s) => s.transcription) ? ' / 書き起こしあり' : ''}
              </div>
            )}
            {batchPreview && (
              <div className="text-[11px] font-bold text-slate-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2 space-y-0.5" data-testid="exam-batch-preview">
                <div>取り込みプレビュー（保存前）</div>
                {batchPreview.rows.map((r) => (
                  <div key={r.problemId} className={r.score === null ? 'text-amber-700' : ''}>
                    第{r.number}問: {r.score !== null ? `${r.score}点` : r.hasSection ? '点数を読み取れませんでした' : 'セクションがありません'}
                  </div>
                ))}
                <div>合計 {batchPreview.totalScore} / 150点</div>
                <div className={batchPreview.hasOverall ? '' : 'text-amber-700'}>
                  全体講評: {batchPreview.hasOverall ? 'あり' : 'なし（このまま保存すると全体講評は付きません）'}
                </div>
              </div>
            )}
            {preview && scoreDetails.some((d) => d.detail) && (
              <div className="text-[11px] font-bold text-slate-600 space-y-0.5">
                {scoreDetails.map((d, i) =>
                  d.detail ? (
                    <div key={i}>
                      第{problemIds.indexOf(d.problemId) + 1}問: {d.detail.score}
                      {d.detail.max !== null ? `/${d.detail.max}` : ''}点として読み取りました
                      {d.detail.max !== null && d.detail.max !== 30
                        ? `（30点満点に換算して${d.detail.normalized}点で保存します）`
                        : d.detail.max === null
                          ? '（満点30として扱います）'
                          : ''}
                    </div>
                  ) : null
                )}
              </div>
            )}
            {preview && unscoredNumbers.length > 0 && (
              <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                {unscoredNumbers.map((n) => `第${n}問`).join('・')}は点数を読み取れませんでした。このまま保存しても記録は残りますが、復習への自動追加はされません。点数を「点数：X / 30」の形に直してから貼ると確実です。
              </div>
            )}
          </div>

          {/* Photos */}
          <div className="space-y-1.5">
            <div className="text-xs font-black text-slate-700">{photoLabel}（任意・複数可）</div>
            <div className="text-[11px] text-slate-500">
              選んだ写真は自動で白黒・長辺1600pxに圧縮して保存します（1枚 約150KB目安）。この画面への貼り付け（Ctrl/⌘+V）でも追加できます。
              {!isSingle && effectiveIntakeKind === 'memo' && existingMemoRecord && existingMemoRecord.media.length > 0
                ? `メモの保管庫の記録には既に${existingMemoRecord.media.length}枚の写真が保存されています。ここで選んだ写真は追加されます。`
                : existingRecord && existingRecord.media.length > 0
                  ? `この回には既に${existingRecord.media.length}枚の写真が保存されています。ここで選んだ写真は追加されます。`
                  : ''}
            </div>
            {isBatch ? (
              <div className="space-y-2">
                {problemIds.map((pid, idx) => {
                  const assigned = photos
                    .map((photo, i) => ({ photo, i }))
                    .filter(({ i }) => photoProblemIds[i] === pid);
                  return (
                    <div key={pid} className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60">
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-black">第{idx + 1}問</span>
                      <span className="text-[11px] font-bold text-slate-600 flex-1 min-w-[120px] truncate">
                        {titleById.get(pid) || '（削除された問題）'}
                        {assigned.length > 0 ? `（写真${assigned.length}枚）` : ''}
                      </span>
                      <input
                        ref={(el) => {
                          if (el) batchFileInputRefs.current.set(pid, el);
                          else batchFileInputRefs.current.delete(pid);
                        }}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) void attachFiles(e.target.files, pid);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => batchFileInputRefs.current.get(pid)?.click()}
                        disabled={isCompressing || isApiSending || isSaving || savedStatus !== null}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 active:scale-95 disabled:opacity-60"
                      >
                        {isCompressing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                        <span>写真を選ぶ</span>
                      </button>
                      {assigned.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 w-full">
                          {assigned.map(({ photo, i }) => (
                            <div key={`photo-${i}`} className="relative w-20 rounded-lg overflow-hidden border border-slate-200 bg-white">
                              <img
                                src={photo.data.startsWith('data:') ? photo.data : `data:${photo.mimeType || 'image/jpeg'};base64,${photo.data}`}
                                alt={photo.name}
                                className="w-full h-14 object-cover"
                              />
                              <div className="px-1.5 py-0.5 text-[9px] font-bold text-slate-600 truncate">{photo.name}</div>
                              {savedStatus === null && !isApiSending && !isSaving && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    removeOriginalAt(i);
                                    setPhotos((prev) => prev.filter((_, j) => j !== i));
                                    setPhotoProblemIds((prev) => prev.filter((_, j) => j !== i));
                                  }}
                                  className="absolute top-0.5 right-0.5 p-1 rounded-md bg-slate-900/70 text-white hover:bg-slate-900 cursor-pointer"
                                  aria-label="写真を外す"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {photos.some((_, i) => !photoProblemIds[i]) && (
                  <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                    問題に割り当てられていない写真が{photos.filter((_, i) => !photoProblemIds[i]).length}枚あります（貼り付けで追加した分）。そのまま保存されますが、保管庫では問題ごとに分かれません。
                  </div>
                )}
              </div>
            ) : (
              <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void attachFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isCompressing || isApiSending || isSaving || savedStatus !== null}
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-60"
            >
              {isCompressing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
              <span>{isCompressing ? '圧縮中…' : '写真を選ぶ'}</span>
            </button>
            {photos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {photos.map((photo, i) => (
                  <div key={`photo-${i}`} className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                    <img
                      src={photo.data.startsWith('data:') ? photo.data : `data:${photo.mimeType || 'image/jpeg'};base64,${photo.data}`}
                      alt={photo.name}
                      className="w-full h-24 object-cover"
                    />
                    <div className="px-2 py-1 text-[10px] font-bold text-slate-600 flex items-center justify-between gap-1">
                      <span className="truncate">{photo.name}</span>
                      <span className="shrink-0">{Math.max(1, Math.round(estimateDataUrlByteSize(photo.data) / 1024))}KB</span>
                    </div>
                    {savedStatus === null && !isApiSending && !isSaving && (
                      <button
                        type="button"
                        onClick={() => {
                          removeOriginalAt(i);
                          setPhotos((prev) => prev.filter((_, j) => j !== i));
                          setPhotoProblemIds((prev) => prev.filter((_, j) => j !== i));
                        }}
                        className="absolute top-1 right-1 p-1.5 rounded-lg bg-slate-900/70 text-white hover:bg-slate-900 cursor-pointer"
                        aria-label="写真を外す"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
              </>
            )}
          </div>

          {/* 原本を共有シートで Drive へ送る */}
          <PhotoOriginalsShare originalFiles={originalFiles} disabled={savedStatus !== null || isApiSending || isSaving} />

          {/* Drive URL */}
          <DriveUrlField
            inputId="exam-set-drive-url"
            value={driveUrl}
            onChange={setDriveUrl}
            disabled={savedStatus !== null || isApiSending || isSaving}
            focusClass="focus:border-rose-500 focus:ring-rose-200"
          />

          {error && <div className="text-xs font-bold text-rose-600">{error}</div>}
          {savedStatus !== null && (
            <div className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span className="text-xs font-bold text-emerald-800">
                {MEDIA_RESULT_LABEL[savedStatus]}
                {savedMediaError && (
                  <span className="block mt-1 font-bold text-rose-700" data-testid="intake-media-error">
                    理由: {savedMediaError}
                    {(savedMediaError.includes('(401)') || savedMediaError.includes('(403)')) &&
                      '（トークンの期限切れ・権限不足の可能性。同期パネルの「保管庫の写真用Gist接続」でトークンを貼り直して再送できます）'}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={requestClose}
            className="px-4 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-all cursor-pointer active:scale-95"
          >
            {savedStatus !== null ? '閉じる' : 'キャンセル'}
          </button>
          {savedStatus === null && !isApiSending && !isSaving && (
            <button
              type="button"
              onClick={handleSave}
              disabled={!rawText.trim() || problemIds.length === 0 || isSaving || isApiSending || isCompressing}
              className="px-5 py-2.5 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSaving ? '保存中…' : '取り込んで保存する'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ExamSetIntakeModal;
