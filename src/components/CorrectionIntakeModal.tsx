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
  getCorrectionMediaFileName,
  parseCorrectionText,
} from '../lib/correctionStorage';
import {
  resolveIntakeDriveUrl,
} from '../lib/originalsDrive';
import {
  DriveUrlField,
  PhotoOriginalsShare,
  usePhotoOriginals,
} from './DriveOriginalsSection';
import {
  EXAM_GRADING_API_DAILY_LIMIT,
  loadExamApiUsageToday,
  loadExamGradingApiKey,
} from '../lib/examGradingApi';
import { runMemoCorrectionApi } from '../lib/memoCorrectionApi';
import { MEMO_EXERCISE_SYSTEM_INSTRUCTIONS } from '../lib/memoExerciseInstructions';
import { ApiKeySettingsGuide } from './ApiKeySettings';
import { dedupeNewPhotos } from '../lib/photoDedupe';
interface CorrectionIntakeModalProps {
  isOpen: boolean;
  problems: MathProblem[];
  problemIds: string[];
  onClose: () => void;
  /** レコードと圧縮済み写真を保存し、最終的な写真の保存状態を返す */
  onSave: (record: CorrectionRecord, photos: FilePayload[]) => Promise<CorrectionSaveResult>;
  /**
   * 取り込み直しモード: 指定すると、そのレコード（同じ id・作成日時・問題）を
   * 新しく貼った返信で上書きする。写真を選ばなければ既存の写真が残る。
   */
  reimportRecord?: CorrectionRecord | null;
  /** レコードの種別（既定 'memo-exercise'。本番保管庫の取り込み直しでは 'exam-set'） */
  kind?: CorrectionRecord['kind'];
  /**
   * APIで直接添削する入口から開いた場合 true（v325、メモ演習のみ）。
   * コーチを選んでメモ写真を送信すると、返信が貼り付け欄に入る。
   */
  apiMode?: boolean;
  /** v332: 最初から写真欄に入れておく画像 (手書きメモなど)。消すこともできる */
  initialPhotos?: { photo: FilePayload; problemId?: string }[];
  /** APIモードで最初に選ばれているコーチ（メモ演習画面の選択とそろえる） */
  initialCoachId?: string;
  /** APIモードでコーチを選び直した時の通知（画面側の選択とそろえる） */
  onCoachChange?: (coachId: string) => void;
}

const MEDIA_RESULT_LABEL: Record<CorrectionMediaStatus, string> = {
  none: '保存しました（写真なし）',
  synced: '保存しました。写真はクラウド（Gist）に保存済みです',
  'local-only': '保存しました。写真はこの端末のみに保存されています（Gist未接続）',
  failed: 'テキストは保存しましたが、写真のクラウド保存に失敗しました（この端末には残っています）',
  'failed-lost': 'テキストは保存しましたが、写真は保存できませんでした（この端末にも残っていません）。写真を選び直して取り込み直してください',
};

export const CorrectionIntakeModal: React.FC<CorrectionIntakeModalProps> = ({
  isOpen,
  problems,
  problemIds,
  onClose,
  onSave,
  reimportRecord,
  kind = 'memo-exercise',
  apiMode = false,
  initialPhotos,
  initialCoachId,
  onCoachChange,
}) => {
  const isReimport = !!reimportRecord;
  const [rawText, setRawText] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [photos, setPhotos] = useState<FilePayload[]>([]);
  // 写真ごとの割り当て先問題ID（photos と同じ並び。手書き画像は問題が分かる）
  const [photoProblemIds, setPhotoProblemIds] = useState<(string | undefined)[]>([]);
  // 圧縮前の原本 File（共有シートで原寸を送るために保持。写真と同じ順番・件数）
  const { originalFiles, addOriginals, removeOriginalAt, resetOriginals } = usePhotoOriginals();
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedStatus, setSavedStatus] = useState<CorrectionMediaStatus | null>(null);
  const [savedMediaError, setSavedMediaError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // API直接添削（v325）: キーは本番セット添削と同じ専用キー（端末内のみ）。
  const [coachId, setCoachId] = useState<string>(MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0].id);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiUsageToday, setApiUsageToday] = useState(0);
  const [isApiSending, setIsApiSending] = useState(false);
  const [apiElapsedSec, setApiElapsedSec] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiDone, setApiDone] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // v342: 初期化は開いた瞬間だけ (保存・同期で記録が変わっても入力を消さない)
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened) {
      setRawText('');
      setDriveUrl(resolveIntakeDriveUrl(reimportRecord?.driveUrl));
      setPhotos(initialPhotos ? initialPhotos.map((x) => x.photo) : []);
      setPhotoProblemIds(initialPhotos ? initialPhotos.map((x) => x.problemId) : []);
      resetOriginals();
      setIsCompressing(false);
      setIsSaving(false);
      setSavedStatus(null);
      setError(null);
      setCoachId(
        MEMO_EXERCISE_SYSTEM_INSTRUCTIONS.some((c) => c.id === initialCoachId)
          ? (initialCoachId as string)
          : MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0].id
      );
      setHasApiKey(!!loadExamGradingApiKey());
      setApiUsageToday(loadExamApiUsageToday());
      setIsApiSending(false);
      setApiElapsedSec(0);
      setApiError(null);
      setApiDone(false);
      if (!apiMode) setTimeout(() => textareaRef.current?.focus(), 60);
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
    return parseCorrectionText(rawText, problemIds, kind);
  }, [rawText, problemIds]);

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

  const trimmedDriveUrl = driveUrl.trim();
  const driveUrlValid = trimmedDriveUrl === '' || /^https?:\/\//i.test(trimmedDriveUrl);

  // v342: 送信中・保存中は閉じられない (二重送信・返信の混入を防ぐ)
  const busy = isApiSending || isSaving || isCompressing;
  const requestClose = () => { if (!busy) onClose(); };

  if (!isOpen) return null;

  const attachFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    setIsCompressing(true);
    setError(null);
    try {
      const compressed: FilePayload[] = [];
      for (const f of list) {
        compressed.push(await compressMemoPhoto(f, f.name || 'memo_photo.jpg'));
      }
      addOriginals(list);
      setPhotos((prev) => [...prev, ...compressed]);
      setPhotoProblemIds((prev) => [...prev, ...compressed.map(() => undefined)]);
    } catch {
      setError('写真の読み込み・圧縮に失敗しました。別の写真で試してください。');
    } finally {
      setIsCompressing(false);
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

  /** APIで直接添削し、返信を貼り付け欄へ入れる（プレビュー確認→保存は従来通り）。 */
  const handleApiSend = async () => {
    if (isApiSending || isSaving || savedStatus !== null) return;
    const apiKey = loadExamGradingApiKey();
    if (!apiKey) {
      setApiError('添削専用プロジェクトのAPIキーが未設定です。管理画面の「APIキー」欄（Math Grading用）で設定してください。');
      return;
    }
    if (photos.length === 0) {
      setApiError('メモの写真を選んでから送信してください。');
      return;
    }
    const selectedProblems = problemIds
      .map((id) => problems.find((p) => p.id === id))
      .filter((p): p is MathProblem => !!p);
    if (selectedProblems.length !== problemIds.length) {
      setApiError('問題の一部が見つからないため送信を止めました。演習画面で問題がそろっているか確認してください。');
      return;
    }
    const coach =
      MEMO_EXERCISE_SYSTEM_INSTRUCTIONS.find((c) => c.id === coachId) ||
      MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0];
    setIsApiSending(true);
    setApiElapsedSec(0);
    setApiError(null);
    setApiDone(false);
    try {
      const text = await runMemoCorrectionApi(apiKey, {
        coach,
        problems: selectedProblems,
        photos: photos.map((photo, i) => ({ photo, problemId: photoProblemIds[i] })),
      });
      setRawText(text);
      setApiDone(true);
    } catch (e) {
      setApiError(e instanceof Error ? e.message : '添削に失敗しました。従来のコピー往復でも進められます。');
    } finally {
      setIsApiSending(false);
      setApiUsageToday(loadExamApiUsageToday());
    }
  };

  const handleSave = async () => {
    const text = rawText.trim();
    if (!text || isSaving || isApiSending || savedStatus !== null) return;
    // v343: 同じ画像の重複を除いて保存する
    const savePhotos = dedupeNewPhotos([], photos).photos;
    setIsSaving(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      if (reimportRecord) {
        const parsed = parseCorrectionText(text, reimportRecord.problemIds, reimportRecord.kind);
        // 取り込み直しても、その問題への質問ログは引き継ぐ（問題IDで対応付け）
        const oldQaByProblem = new Map(
          reimportRecord.sections.filter((s) => s.qaLog && s.qaLog.length > 0).map((s) => [s.problemId, s.qaLog])
        );
        const sections = parsed.sections.map((s) => {
          const qa = s.problemId ? oldQaByProblem.get(s.problemId) : undefined;
          return qa ? { ...s, qaLog: qa } : s;
        });
        const overallText = parsed.overallText;
        const hasNewPhotos = savePhotos.length > 0;
        const mediaFileName = getCorrectionMediaFileName(reimportRecord.id);
        const record: CorrectionRecord = {
          ...reimportRecord,
          updatedAt: now,
          rawText: text,
          sections,
          overallText,
          media: hasNewPhotos
            ? savePhotos.map((p) => ({
                gistFileName: mediaFileName,
                name: p.name,
                byteSize: estimateDataUrlByteSize(p.data),
                group: 'memo' as const,
                label: 'メモの写真',
              }))
            : reimportRecord.media,
          mediaStatus: hasNewPhotos ? 'local-only' : reimportRecord.mediaStatus,
          driveUrl: driveUrlValid && trimmedDriveUrl ? trimmedDriveUrl : undefined,
        };
        const saveResult = await onSave(record, savePhotos);
        setSavedStatus(saveResult.status);
        setSavedMediaError(saveResult.mediaError ?? null);
        return;
      }
      const id = createCorrectionRecordId();
      const { sections, overallText } = parseCorrectionText(text, problemIds, kind);
      const mediaFileName = getCorrectionMediaFileName(id);
      const record: CorrectionRecord = {
        id,
        createdAt: now,
        updatedAt: now,
        kind,
        problemIds: [...problemIds],
        rawText: text,
        sections,
        overallText,
        media: savePhotos.map((p) => ({
          gistFileName: mediaFileName,
          name: p.name,
          byteSize: estimateDataUrlByteSize(p.data),
          group: 'memo' as const,
          label: 'メモの写真',
        })),
        mediaStatus: savePhotos.length > 0 ? 'local-only' : 'none',
        driveUrl: driveUrlValid && trimmedDriveUrl ? trimmedDriveUrl : undefined,
      };
      const saveResult = await onSave(record, savePhotos);
      setSavedStatus(saveResult.status);
      setSavedMediaError(saveResult.mediaError ?? null);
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
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 bg-teal-600 text-white shrink-0">
          <div className="min-w-0">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <ClipboardPaste className="w-4 h-4 shrink-0" />
              <span>{isReimport ? '添削結果を取り込み直す' : apiMode ? 'APIで添削' : '添削結果を取り込む'}</span>
            </div>
            <div className="text-[11px] text-teal-100 mt-0.5 truncate">
              {isReimport
                ? '新しい返信を貼ると、この記録の内容だけが上書きされます（写真・日時はそのまま）'
                : apiMode
                  ? 'コーチとメモ写真を選んでAPIへ送ると、返信が下の欄に入ります。プレビューを確認して保存してください'
                  : 'AI Studioの返信を貼ると、問題ごとに自動で振り分けて保存します'}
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

          {/* API直接添削（v325） */}
          {apiMode && !isReimport && (
            <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/60 px-3 py-3" data-testid="memo-api-panel">
              <div className="text-xs font-black text-slate-800">
                APIで添削する
                <span className="ml-2 text-[10px] font-bold text-slate-500">
                  今日の使用 {apiUsageToday} / {EXAM_GRADING_API_DAILY_LIMIT}回（目安・太平洋時間0時リセット）
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                コーチを選んで、下でメモ写真を選んでから送信してください。指示文と5問の問題文・突破口はアプリから自動で送ります（解説全文は送りません）。
                無料枠では送った内容がGoogleの製品改善に使われる条件が付きます。
              </p>
              <div className="space-y-1.5">
                <div className="text-[11px] font-black text-slate-700">コーチ</div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="添削コーチの選択">
                  {MEMO_EXERCISE_SYSTEM_INSTRUCTIONS.map((coach) => {
                    const active = coach.id === coachId;
                    return (
                      <button
                        key={coach.id}
                        type="button"
                        data-testid="memo-api-coach"
                        data-coach-id={coach.id}
                        aria-pressed={active}
                        disabled={isApiSending || savedStatus !== null}
                        onClick={() => {
                          setCoachId(coach.id);
                          onCoachChange?.(coach.id);
                        }}
                        className={`px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer active:scale-95 disabled:opacity-60 ${
                          active
                            ? 'bg-teal-600 text-white shadow-2xs font-black'
                            : 'bg-white text-slate-700 border border-slate-300 hover:bg-teal-50'
                        }`}
                      >
                        {coach.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              {!hasApiKey ? (
                <div className="space-y-1.5" data-testid="memo-api-key-guide">
                  <p className="text-[11px] font-black text-slate-700">
                    添削専用プロジェクトのAPIキーが未設定です
                  </p>
                  <p className="text-[11px] text-slate-500">
                    キーの設定は管理画面の「APIキー」欄（Math Grading用）にあります。本番セットの添削と同じキーで、キーはこの端末の中だけに保存されます。
                  </p>
                  <ApiKeySettingsGuide label="管理画面で設定する" />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleApiSend()}
                    disabled={isApiSending || isSaving || isCompressing || savedStatus !== null}
                    data-testid="memo-api-send"
                    className="px-4 py-2.5 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
                  >
                    {isApiSending && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isApiSending ? `添削中… ${apiElapsedSec}秒` : 'APIで添削する'}</span>
                  </button>
                  <ApiKeySettingsGuide label="キーの貼り替えは管理画面で" />
                </div>
              )}
              {apiDone && !apiError && (
                <div className="text-[11px] font-bold text-emerald-700">
                  返信を受け取りました。下のプレビューを確認して「添削を保存する」を押してください。
                </div>
              )}
              {apiError && (
                <div className="text-[11px] font-bold text-rose-700 bg-white border border-rose-200 rounded-lg px-2.5 py-2" data-testid="memo-api-error">
                  {apiError}
                </div>
              )}
            </div>
          )}

          {/* Paste area */}
          <div className="space-y-1.5">
            <label className="text-xs font-black text-slate-700" htmlFor="correction-paste-textarea">
              {apiMode && !isReimport ? 'APIの返信（手で直してもOK）' : 'AI Studioの返信を貼り付け'}
            </label>
            <textarea
              id="correction-paste-textarea"
              ref={textareaRef}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="## 第1問 …&#10;### メモの書き起こし&#10;… の形式の返信全文をここに貼り付け"
              className="w-full h-44 rounded-xl border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-200 outline-none p-3 text-base sm:text-xs leading-relaxed resize-y"
              disabled={savedStatus !== null || isApiSending || isSaving}
            />
            {preview && (
              <div className="text-[11px] font-bold text-teal-700">
                取り込みプレビュー: セクション {preview.sections.length}件
                {preview.overallText ? ' / 全体講評あり' : ''}
                {preview.sections.some((s) => s.transcription) ? ' / 書き起こしあり' : ''}
              </div>
            )}
          </div>

          {/* Photos */}
          <div className="space-y-1.5">
            <div className="text-xs font-black text-slate-700">手書きメモの写真（任意・複数可）</div>
            <div className="text-[11px] text-slate-500">
              選んだ写真は自動で白黒・長辺1600pxに圧縮して保存します（1枚 約150KB目安）。この画面への貼り付け（Ctrl/⌘+V）でも追加できます。
              {isReimport && '写真を選ばなければ、今の写真がそのまま残ります。選んだ場合は新しい写真に差し替わります。'}
            </div>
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
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-700 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-60"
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
          </div>

          {/* 原本を共有シートで Drive へ送る */}
          <PhotoOriginalsShare originalFiles={originalFiles} disabled={savedStatus !== null || isApiSending || isSaving} />

          {/* Drive URL */}
          <DriveUrlField
            inputId="correction-drive-url"
            value={driveUrl}
            onChange={setDriveUrl}
            disabled={savedStatus !== null || isApiSending || isSaving}
            focusClass="focus:border-teal-500 focus:ring-teal-200"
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
              className="px-5 py-2.5 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSaving ? '保存中…' : isReimport ? '上書き保存する' : '添削を保存する'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default CorrectionIntakeModal;
