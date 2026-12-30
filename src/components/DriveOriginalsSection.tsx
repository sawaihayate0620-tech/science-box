/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, ExternalLink, Link2, Share2 } from 'lucide-react';
import {
  sanitizeOriginalsDriveFolderUrl,
} from '../lib/originalsDrive';
import { needsShareConversion, prepareFileForShare, shouldSurfaceShareError } from '../lib/shareOriginals';

/** 診断表示用のファイルサイズ整形（例: 2.3MB / 216KB） */
function formatFileSize(bytes: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return 'サイズ不明';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/**
 * 取り込み画面で選んだ写真の「原本（圧縮前 File）」を保持するフック。
 * 圧縮済み FilePayload と同じ順番・同じ件数で並ぶよう、追加・削除は
 * 呼び出し側が写真の追加・削除と必ず対で呼ぶこと。
 */
export function usePhotoOriginals() {
  const [originalFiles, setOriginalFiles] = useState<File[]>([]);
  const addOriginals = useCallback((files: File[]) => {
    setOriginalFiles((prev) => [...prev, ...files]);
  }, []);
  const removeOriginalAt = useCallback((index: number) => {
    setOriginalFiles((prev) => prev.filter((_, j) => j !== index));
  }, []);
  const resetOriginals = useCallback(() => {
    setOriginalFiles([]);
  }, []);
  return { originalFiles, addOriginals, removeOriginalAt, resetOriginals };
}

/**
 * 「原本を共有（Driveへ送る）」ボタン群。
 * OS の共有シート（Web Share API）で圧縮前の原寸写真を Drive アプリ等へ送る。
 *
 * 実機（iPad Safari）での経緯（2026-11-21）:
 * - v55: まとめて全部を渡すと共有シートが出る前に失敗した。
 * - v57: 1枚ずつ＋共有直前の形式正規化（HEIC→原寸JPEG）を入れたが、それでも
 *   「何も起こらない」ままだった。原因は、クリックハンドラ内で変換を
 *   await してから navigator.share を呼んでいたこと。iOS Safari / WebKit
 *   では share() はクリックのジェスチャー有効期間内に同期的に呼ぶ必要が
 *   あり、await を挟むと即座に AbortError で reject される。さらにその
 *   AbortError を「ユーザーキャンセル」として握りつぶしていたため、
 *   シートもエラー表示も出ない症状になっていた。
 * - v58: 変換は写真を選んだ時点で裏側で済ませておき（preparedFiles）、
 *   クリック時は navigator.share を最初に同期的に呼ぶ。即座の AbortError
 *   （600ms 未満）は開始失敗として画面に表示する（shouldSurfaceShareError）。
 *
 * 共有できない場合の逃げ道として、原本ファイルをそのままダウンロード
 * 保存する「保存」ボタンも1枚ずつ用意する。共有に対応しない端末・
 * ブラウザでは共有ボタンを無効化し、その旨を表示する。
 * 共有の失敗・キャンセルが取り込み保存に影響することはない。
 */
export const PhotoOriginalsShare: React.FC<{
  originalFiles: File[];
  disabled?: boolean;
}> = ({ originalFiles, disabled }) => {
  const [shareError, setShareError] = useState<string | null>(null);
  // 共有シート表示待ちの間は全共有ボタンを無効化する（連打で share() が重なるのを防ぐ）
  const [isSharing, setIsSharing] = useState(false);
  // 共有用に下ごしらえ済みのファイル（originalFiles と同じ並び）。null = 変換中。
  // 変換は選択時点で裏側で行い、クリック時は await を挟まず share() を呼ぶ。
  const [preparedFiles, setPreparedFiles] = useState<(File | null)[]>([]);
  const prepGenRef = useRef(0);

  useEffect(() => {
    const gen = ++prepGenRef.current;
    if (originalFiles.length === 0) {
      setPreparedFiles([]);
      return;
    }
    // 変換不要なファイルは即座に使える。変換が要るものだけ null（準備中）にする
    setPreparedFiles(originalFiles.map((f) => (needsShareConversion(f) ? null : f)));
    originalFiles.forEach((f, i) => {
      if (!needsShareConversion(f)) return;
      void prepareFileForShare(f).then((prepared) => {
        // 写真の選び直しで世代が進んでいたら、古い結果は捨てる
        if (prepGenRef.current !== gen) return;
        setPreparedFiles((prev) => {
          if (prev.length !== originalFiles.length) return prev;
          const next = [...prev];
          next[i] = prepared;
          return next;
        });
      });
    });
  }, [originalFiles]);

  const shareSupported =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const canSharePrepared = (file: File): boolean => {
    if (!shareSupported) return false;
    try {
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  };

  const canShareEach = useMemo(
    () => preparedFiles.map((pf) => (pf ? canSharePrepared(pf) : false)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preparedFiles]
  );

  const allPrepared = preparedFiles.length === originalFiles.length && preparedFiles.every((pf) => pf !== null);

  const canShareAll = useMemo(() => {
    if (originalFiles.length === 0 || !allPrepared) return false;
    if (!shareSupported) return false;
    try {
      return navigator.canShare({ files: preparedFiles as File[] });
    } catch {
      return false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preparedFiles, allPrepared, originalFiles.length]);

  const handleShareFailure = (err: unknown, elapsedMs: number) => {
    const e = err as Error | null;
    const name = e && e.name ? e.name : '';
    // ユーザーが共有シートを閉じた（時間をかけた AbortError）場合は何もしない
    if (!shouldSurfaceShareError(name, elapsedMs)) return;
    const detail = name ? `${name}${e && e.message ? `: ${e.message}` : ''}` : String(err);
    if (name === 'AbortError') {
      // 即座の AbortError = 共有を開始できなかった（ジェスチャー失効など）
      setShareError(`共有を開始できませんでした（${detail}）。写真の保存には影響ありません。`);
    } else {
      setShareError(`共有に失敗しました（${detail}）。写真の保存には影響ありません。`);
    }
  };

  // 重要: navigator.share はクリックハンドラの中で最初に・同期的に呼ぶこと。
  // await や Promise.all を挟むと iOS Safari がジェスチャー失効とみなし、
  // シートを出す前に即座に AbortError で失敗する（v57 までの不具合）。
  const handleShareFiles = (files: File[]) => {
    if (isSharing || files.length === 0 || !shareSupported) return;
    setShareError(null);
    setIsSharing(true);
    const startedAt = Date.now();
    let promise: Promise<void>;
    try {
      promise = navigator.share({ files, title: '原稿写真' });
    } catch (err) {
      setIsSharing(false);
      handleShareFailure(err, Date.now() - startedAt);
      return;
    }
    promise.then(
      () => setIsSharing(false),
      (err) => {
        setIsSharing(false);
        handleShareFailure(err, Date.now() - startedAt);
      }
    );
  };

  const handleDownload = (file: File) => {
    try {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name || 'photo';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      // ダウンロードに失敗しても取り込み保存には影響させない
    }
  };

  const shareBtnClass =
    'px-3 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-sky-50 border border-sky-300 text-sky-700 text-[11px] font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="space-y-1.5 pt-1">
      <div className="text-[11px] text-slate-500">
        圧縮前の原寸写真を共有シートからDriveアプリへ送れます。送った写真は共通の原稿フォルダへ保存してください。
      </div>
      <div className="text-[11px] text-slate-500">
        まとめて送れないときは、1枚ずつ共有してください。共有できないときは「保存」して、Driveアプリからアップロードしてください。
      </div>
      <button
        type="button"
        data-testid="share-originals-button"
        onClick={() => handleShareFiles(preparedFiles.filter((pf): pf is File => pf !== null))}
        disabled={disabled || isSharing || !canShareAll}
        className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-sky-50 border border-sky-300 text-sky-700 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Share2 className="w-3.5 h-3.5" />
        <span>原本をまとめて共有（Driveへ送る）</span>
      </button>
      {originalFiles.length > 0 && (
        <ul className="space-y-1.5" data-testid="share-originals-list">
          {originalFiles.map((file, i) => {
            const prepared = preparedFiles[i] ?? null;
            return (
            <li
              key={`${file.name}-${i}`}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-2 py-1.5"
            >
              <span className="text-[11px] font-bold text-slate-600 truncate max-w-[45%]">
                {i + 1}枚目：{file.name || 'photo'}
              </span>
              <span className="text-[10px] text-slate-500" data-testid={`share-original-meta-${i}`}>
                （{file.type || '形式不明'}・{formatFileSize(file.size)}）
              </span>
              <button
                type="button"
                data-testid={`share-original-one-${i}`}
                onClick={() => {
                  if (prepared) handleShareFiles([prepared]);
                }}
                disabled={disabled || isSharing || !prepared || !canShareEach[i]}
                className={shareBtnClass}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{prepared ? `${i + 1}枚目を共有` : '準備中'}</span>
              </button>
              <button
                type="button"
                data-testid={`download-original-${i}`}
                onClick={() => handleDownload(file)}
                disabled={disabled}
                className="px-3 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                <span>原本を保存</span>
              </button>
            </li>
            );
          })}
        </ul>
      )}
      {originalFiles.length === 0 ? (
        <div className="text-[11px] text-slate-500">写真を選ぶと、原寸のまま送れるようになります。</div>
      ) : !shareSupported ? (
        <div className="text-[11px] font-bold text-slate-500">
          この端末・ブラウザでは共有が使えません（iPad/iPhoneで使えます）
        </div>
      ) : null}
      {shareError && <div className="text-[11px] font-bold text-rose-600">{shareError}</div>}
    </div>
  );
};

/**
 * 取り込み画面の「原稿のDriveリンク」欄（共通部品）。
 * - 「Driveを開く」: 欄の値を新しいタブで開く。
 *   iPad/iPhone では drive.google.com のリンクから Drive アプリが開く。
 */
export const DriveUrlField: React.FC<{
  inputId: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** フォーカス時の枠色クラス（モーダルのアクセント色に合わせる） */
  focusClass: string;
}> = ({ inputId, value, onChange, disabled, focusClass }) => {
  const trimmed = value.trim();
  const cleanValue = sanitizeOriginalsDriveFolderUrl(value);
  const isInvalid = trimmed !== '' && cleanValue === '';
  const openUrl = cleanValue;

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-black text-slate-700 flex items-center gap-1.5" htmlFor={inputId}>
        <Link2 className="w-3.5 h-3.5 text-sky-600" />
        <span>原稿のDriveリンク（任意）</span>
      </label>
      <input
        id={inputId}
        type="url"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://drive.google.com/drive/folders/…"
        className={`w-full rounded-xl border border-slate-300 focus:ring-2 outline-none px-3 py-2 text-xs ${focusClass}`}
        disabled={disabled}
      />
      <div className="text-[11px] text-slate-500">
        原寸の原稿を置いたDriveのリンクです。その回のフォルダのリンクでOKです。
      </div>
      {isInvalid && (
        <div className="text-[11px] font-bold text-amber-600">
          http(s):// で始まるURLではないため、このリンクは保存されません（保存自体はできます）。
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          data-testid="drive-open-button"
          onClick={() => {
            if (openUrl) window.open(openUrl, '_blank', 'noopener,noreferrer');
          }}
          disabled={!openUrl || disabled}
          className="px-3 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-sky-50 border border-sky-300 text-sky-700 text-[11px] font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Driveを開く</span>
        </button>
      </div>
    </div>
  );
};

export default DriveUrlField;
