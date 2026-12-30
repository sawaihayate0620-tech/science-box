/**
 * 問題を放り込む箱（v296・解説生成API化 第2段）。
 *
 * 写真・スクショ・PDF・問題文の貼り付けを受け付け、取り込み待ちとして
 * 端末内に保存する（同期には載せない。放り込んだ端末で処理まで済ませる）。
 * 処理は1問ずつ自動: 文字起こし（Flash-Lite）→分割→重複チェック→
 * 解説生成（Helium、第1段の経路）→実パーサ検証→解説の取り込み箱。
 * 要確認・重複の疑いがある問題は生成前に止めて、本人の確認を待つ。
 * 手で押す生成は確認を1回挟む（自動処理の列は止めない）。
 * この部品は常時マウントされ、モーダルを閉じていても列の処理は続く。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { MathProblem, ProblemFolder } from '../types';
import { getStoredDecisionApiKey } from '../lib/decisionClient';
import type { ExplanationInboxContext } from '../lib/explanationInbox';
import {
  EXPLANATION_API_DAILY_LIMIT,
  loadExplanationApiUsageToday,
} from '../lib/explanationGenerationApi';
import { compressAndResizeImage } from '../lib/imageUtils';
import type { MuseExplanationInboxItem } from '../lib/musePatrol';
import {
  applyDuplicateCheck,
  generateIntakeExplanation,
  intakeItemIsFinished,
  intakeItemLabel,
  intakeItemStatusText,
  loadIntakeItems,
  runTranscription,
  saveIntakeItems,
  INTAKE_PDF_MAX_BYTES,
  type IntakeItem,
  type IntakeProblem,
} from '../lib/problemIntake';

interface ProblemIntakeModalProps {
  isOpen: boolean;
  onClose: () => void;
  problems: MathProblem[];
  folders: ProblemFolder[];
  tags: string[];
  sources: string[];
  onAddExplanationInboxItem: (item: MuseExplanationInboxItem) => void;
  /** 取り込み待ち件数の変化をホームの入口バッジへ伝える */
  onWaitingCountChange?: (count: number) => void;
  /** APIキーなしで問題文だけ手入力して登録する入口 */
  onOpenManualCreate?: () => void;
}

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export const ProblemIntakeModal: React.FC<ProblemIntakeModalProps> = ({
  isOpen,
  onClose,
  problems,
  folders,
  tags,
  sources,
  onAddExplanationInboxItem,
  onWaitingCountChange,
  onOpenManualCreate,
}) => {
  const [items, setItems] = useState<IntakeItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [openProblemId, setOpenProblemId] = useState<string | null>(null);
  const [confirmProblemId, setConfirmProblemId] = useState<string | null>(null);
  const [usageToday, setUsageToday] = useState(() => loadExplanationApiUsageToday());
  const [genStartedAt, setGenStartedAt] = useState<number | null>(null);
  // 文字起こしの返信が読めず自動再試行している取り込み待ちのid（v297）
  const [autoRetryItemId, setAutoRetryItemId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const itemsRef = useRef<IntakeItem[]>([]);
  const processingRef = useRef(false);
  const problemsRef = useRef(problems);
  problemsRef.current = problems;
  const ctxRef = useRef<ExplanationInboxContext>({ problems, sources, folders, tags });
  ctxRef.current = { problems, sources, folders, tags };

  const updateItems = useCallback((updater: (prev: IntakeItem[]) => IntakeItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
    void saveIntakeItems(next).catch(() => {
      setNotice('取り込み待ちの保存に失敗しました。端末の空き容量を確認してください。');
    });
  }, []);

  useEffect(() => {
    let alive = true;
    void loadIntakeItems().then((loadedItems) => {
      if (!alive) return;
      itemsRef.current = loadedItems;
      setItems(loadedItems);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (genStartedAt === null) return;
    const t = window.setInterval(() => setNowTick(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [genStartedAt]);

  const patchItem = useCallback(
    (itemId: string, patch: Partial<IntakeItem>) => {
      updateItems((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it))
      );
    },
    [updateItems]
  );

  const patchProblem = useCallback(
    (itemId: string, problemId: string, patch: Partial<IntakeProblem>) => {
      updateItems((prev) =>
        prev.map((it) =>
          it.id === itemId
            ? {
                ...it,
                problems: it.problems.map((p) =>
                  p.id === problemId ? { ...p, ...patch } : p
                ),
              }
            : it
        )
      );
    },
    [updateItems]
  );

  /** 完了した分の写真を消す（取り込み済みの行だけ残す） */
  const dropPhotoIfFinished = useCallback(
    (itemId: string) => {
      const item = itemsRef.current.find((it) => it.id === itemId);
      if (item && intakeItemIsFinished(item) && item.dataUrl) {
        patchItem(itemId, { dataUrl: undefined });
      }
    },
    [patchItem]
  );

  const generateOne = useCallback(
    async (item: IntakeItem, p: IntakeProblem): Promise<void> => {
      const apiKey = getStoredDecisionApiKey();
      if (!apiKey) {
        patchProblem(item.id, p.id, {
          status: 'failed',
          error:
            '判定用（理科判定用）のAPIキーが未設定です。管理画面の「APIキー」欄（理科判定用）で設定すると使えます。',
        });
        return;
      }
      patchProblem(item.id, p.id, { status: 'generating', error: undefined });
      setGenStartedAt(Date.now());
      setNowTick(Date.now());
      try {
        const validation = await generateIntakeExplanation(
          apiKey,
          item,
          p,
          { title: p.title, field: p.fieldCandidate, source: p.sourceCandidate },
          ctxRef.current
        );
        if (validation.ok === false) {
          patchProblem(item.id, p.id, { status: 'failed', error: validation.reason });
          return;
        }
        onAddExplanationInboxItem(validation.item);
        patchProblem(item.id, p.id, {
          status: 'done',
          error: undefined,
          doneMessage:
            validation.action === 'duplicate'
              ? '解説ができました。取り込み箱の確認カードで「既存を上書き」などを選んでください。'
              : '解説ができて、取り込み箱に入りました。自動で取り込まれます。',
        });
        dropPhotoIfFinished(item.id);
      } catch (err) {
        patchProblem(item.id, p.id, {
          status: 'failed',
          error: err instanceof Error ? err.message : '解説生成に失敗しました。',
        });
      } finally {
        setGenStartedAt(null);
        setUsageToday(loadExplanationApiUsageToday());
      }
    },
    [dropPhotoIfFinished, onAddExplanationInboxItem, patchProblem]
  );

  /** 列の自動処理: 未処理を1件ずつ文字起こしし、きれいな問題は生成まで進める */
  const processQueue = useCallback(async () => {
    if (processingRef.current) return;
    const apiKey = getStoredDecisionApiKey();
    if (!apiKey) return;
    processingRef.current = true;
    try {
      for (;;) {
        const item = itemsRef.current.find((it) => it.status === 'pending');
        if (!item) break;
        patchItem(item.id, { status: 'transcribing', error: undefined });
        try {
          const transcribed = await runTranscription(apiKey, item, () =>
            setAutoRetryItemId(item.id)
          );
          setAutoRetryItemId(null);
          const checked = applyDuplicateCheck(transcribed, problemsRef.current);
          patchItem(item.id, { status: 'ready', problems: checked });
          const fresh = itemsRef.current.find((it) => it.id === item.id);
          if (!fresh) continue;
          for (const p of fresh.problems) {
            // 要確認・重複の疑いがある問題は生成前に止めて本人の確認を待つ
            if (p.status === 'transcribed' && p.uncertain.length === 0) {
              await generateOne(fresh, p);
            }
          }
        } catch (err) {
          setAutoRetryItemId(null);
          patchItem(item.id, {
            status: 'failed',
            error: err instanceof Error ? err.message : '文字起こしに失敗しました。',
          });
        }
      }
    } finally {
      processingRef.current = false;
    }
  }, [generateOne, patchItem]);

  useEffect(() => {
    if (loaded) void processQueue();
  }, [loaded, items, processQueue]);

  const addFiles = async (files: FileList | File[]) => {
    setNotice(null);
    const list = Array.from(files);
    for (const file of list) {
      try {
        if (file.type === 'application/pdf') {
          if (file.size > INTAKE_PDF_MAX_BYTES) {
            setNotice(
              `「${file.name}」は大きすぎます（上限${Math.round(INTAKE_PDF_MAX_BYTES / 1024 / 1024)}MB）。ページを写真に撮って入れてください。`
            );
            continue;
          }
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('PDFの読み込みに失敗しました'));
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
          updateItems((prev) => [
            ...prev,
            {
              id: newId('intake'),
              kind: 'pdf',
              createdAt: new Date().toISOString(),
              status: 'pending',
              fileName: file.name,
              mimeType: 'application/pdf',
              dataUrl,
              problems: [],
            },
          ]);
        } else if (file.type.startsWith('image/')) {
          const compressed = await compressAndResizeImage(file, file.name, 1600, 0.8);
          updateItems((prev) => [
            ...prev,
            {
              id: newId('intake'),
              kind: 'photo',
              createdAt: new Date().toISOString(),
              status: 'pending',
              fileName: file.name,
              mimeType: compressed.mimeType,
              dataUrl: compressed.data,
              problems: [],
            },
          ]);
        } else {
          setNotice(`「${file.name}」は写真・PDFではないため入れられません。`);
        }
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。');
      }
    }
    if (!getStoredDecisionApiKey()) {
      setNotice(
        '判定用（理科判定用）のAPIキーが未設定のため、処理は始まりません。管理画面の「APIキー」欄（理科判定用）で設定してください。放り込んだ分はこの端末に残ります。'
      );
    }
  };

  const addPaste = () => {
    const text = pasteText.trim();
    if (!text) return;
    setPasteText('');
    updateItems((prev) => [
      ...prev,
      {
        id: newId('intake'),
        kind: 'text',
        createdAt: new Date().toISOString(),
        status: 'pending',
        pastedText: text,
        problems: [],
      },
    ]);
  };

  const retryItem = (item: IntakeItem) => {
    patchItem(item.id, { status: 'pending', error: undefined, problems: [] });
  };

  const removeItem = (itemId: string) => {
    updateItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  const genElapsed =
    genStartedAt !== null ? Math.floor((nowTick - genStartedAt) / 1000) : 0;
  const waitingCount = items.filter((it) => !intakeItemIsFinished(it)).length;
  useEffect(() => {
    onWaitingCountChange?.(waitingCount);
  }, [waitingCount, onWaitingCountChange]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/50 flex items-end sm:items-center justify-center"
      data-testid="problem-intake-modal"
      role="dialog"
      aria-label="問題を入れる"
    >
      <div className="bg-white w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl shadow-xl">
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-3 z-10">
          <div>
            <h2 className="text-base font-extrabold text-slate-800">問題を入れる</h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              写真・スクショ・PDF・問題文の貼り付けを放り込むと、文字起こしから解説生成まで自動で進みます。
              取り込み待ちはこの端末だけに保存され、同期には載りません。放り込んだ端末で処理まで済ませてください。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-11 h-11 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          {!getStoredDecisionApiKey() && (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3" data-testid="intake-no-api-guide">
              <p className="text-xs font-bold leading-relaxed text-amber-900">
                判定用（理科判定用）のAPIキーが未設定のため、写真・文章の自動処理は始まりません。放り込んだ分はこの端末に残りますが、問題として解くには手入力の登録が要ります。
              </p>
              {onOpenManualCreate && (
                <button
                  type="button"
                  onClick={onOpenManualCreate}
                  data-testid="intake-manual-create"
                  className="min-h-[44px] w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-extrabold text-white cursor-pointer active:scale-[0.99]"
                >
                  設定なしで問題文を入れる
                </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col items-center gap-1.5 px-3 py-4 bg-blue-50 border border-blue-200 rounded-2xl text-blue-800 text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all">
              <ImagePlus className="w-5 h-5" />
              写真を選ぶ
              <span className="text-[11px] font-bold text-blue-600">普通のカメラの写真でOK</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                data-testid="intake-photo-input"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <label className="flex flex-col items-center gap-1.5 px-3 py-4 bg-slate-50 border border-slate-200 rounded-2xl text-slate-700 text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all">
              <FileUp className="w-5 h-5" />
              PDFを選ぶ
              <span className="text-[11px] font-bold text-slate-500">模試・過去問のファイル</span>
              <input
                type="file"
                accept="application/pdf"
                multiple
                className="hidden"
                data-testid="intake-pdf-input"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="space-y-2">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="問題文を貼り付けても入れられます"
              rows={3}
              data-testid="intake-paste-input"
              className="min-h-[44px] w-full border border-slate-300 rounded-2xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
            />
            <button
              type="button"
              onClick={addPaste}
              disabled={!pasteText.trim()}
              data-testid="intake-paste-add"
              className="min-h-[44px] w-full px-3 py-2.5 bg-slate-800 disabled:opacity-40 text-white text-sm font-extrabold rounded-xl cursor-pointer active:scale-[0.99] transition-all"
            >
              貼り付けた問題文を入れる
            </button>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            文字起こしは軽いモデル（1日500回級の別枠）、解説生成は1日20回までの枠を使います（今日の生成の目安:{' '}
            {usageToday} / {EXPLANATION_API_DAILY_LIMIT}回）。
            無料枠では、送信した内容がGoogleの製品改善に使われる条件があります。
          </p>

          {notice && (
            <p
              className="flex items-start gap-1.5 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"
              data-testid="intake-notice"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </p>
          )}

          <div className="space-y-2.5" data-testid="intake-queue">
            <h3 className="text-xs font-extrabold tracking-widest text-slate-500">
              取り込み待ち{waitingCount > 0 ? `（${waitingCount}件）` : ''}
            </h3>
            {items.length === 0 && (
              <p className="text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-4">
                まだ何も入っていません。間違えた問題や残したい問題を写真に撮って放り込んでください。
              </p>
            )}
            {items.map((item) => (
              <div
                key={item.id}
                className="border border-slate-200 rounded-2xl px-4 py-3 space-y-2"
                data-testid="intake-item"
              >
                <div className="flex items-center gap-3">
                  {item.kind === 'photo' && item.dataUrl ? (
                    <img
                      src={item.dataUrl}
                      alt=""
                      className="w-12 h-12 object-cover rounded-lg border border-slate-200 shrink-0"
                    />
                  ) : (
                    <span className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-extrabold text-slate-500 shrink-0">
                      {item.kind === 'pdf' ? 'PDF' : item.kind === 'text' ? '貼付' : '写真'}
                    </span>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-extrabold text-slate-800 truncate">
                      {intakeItemLabel(item)}
                    </p>
                    <p
                      className="text-xs text-slate-500 flex items-center gap-1"
                      data-testid="intake-item-status"
                    >
                      {(item.status === 'transcribing' ||
                        item.problems.some((p) => p.status === 'generating')) && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      )}
                      <span>
                        {item.problems.some((p) => p.status === 'generating')
                          ? `生成中… ${genElapsed}秒`
                          : autoRetryItemId === item.id &&
                              item.status === 'transcribing'
                            ? '文字起こし中…（返信が読めなかったので自動で再試行中）'
                            : intakeItemStatusText(item)}
                      </span>
                    </p>
                  </div>
                  {item.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => retryItem(item)}
                      data-testid="intake-item-retry"
                      className="min-h-[44px] shrink-0 px-3 py-2 bg-blue-600 text-white text-xs font-extrabold rounded-lg cursor-pointer active:scale-95"
                    >
                      再試行
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label="この取り込み待ちを消す"
                    data-testid="intake-item-remove"
                    className="shrink-0 w-11 h-11 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {item.problems.map((p) => (
                  <div
                    key={p.id}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 space-y-2"
                    data-testid="intake-problem"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-extrabold text-slate-800 min-w-0">
                        {p.title}
                        {p.hasFigure && (
                          <span className="ml-2 text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-2 py-0.5">
                            図あり
                          </span>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenProblemId(openProblemId === p.id ? null : p.id)
                        }
                        data-testid="intake-problem-toggle"
                        className="min-h-[44px] shrink-0 px-2.5 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-extrabold rounded-lg cursor-pointer active:scale-95"
                      >
                        {openProblemId === p.id ? '閉じる' : '確認する'}
                      </button>
                    </div>

                    {p.status === 'duplicate' && (
                      <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2" data-testid="intake-duplicate">
                        既存の問題「{p.duplicateTitle}」と似ているため、生成前に止めています。
                        同じ問題なら消して、別問題なら確認画面から生成してください。
                      </p>
                    )}
                    {p.uncertain.length > 0 && p.status !== 'done' && (
                      <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2" data-testid="intake-uncertain">
                        要確認{p.uncertain.length}件: {p.uncertain.join('／')}
                      </p>
                    )}
                    {p.status === 'failed' && p.error && (
                      <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-2" data-testid="intake-problem-error">
                        {p.error}
                      </p>
                    )}
                    {p.status === 'done' && (
                      <p className="flex items-start gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2" data-testid="intake-problem-done">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{p.doneMessage || '取り込み箱に入りました。'}</span>
                      </p>
                    )}

                    {openProblemId === p.id && (
                      <div className="space-y-2.5" data-testid="intake-confirm">
                        <div className="grid sm:grid-cols-2 gap-2.5">
                          <div>
                            <p className="text-[11px] font-extrabold text-slate-500 mb-1">元の写真</p>
                            {item.kind === 'photo' && item.dataUrl ? (
                              <img
                                src={item.dataUrl}
                                alt="元の問題の写真"
                                className="w-full rounded-lg border border-slate-200"
                              />
                            ) : (
                              <p className="text-xs text-slate-500 bg-white border border-slate-200 rounded-lg px-3 py-3 whitespace-pre-wrap break-words">
                                {item.kind === 'text'
                                  ? item.pastedText
                                  : item.dataUrl
                                    ? 'PDF（生成時に図の条件も読み取ります）'
                                    : '写真は取り込み完了後に消えています'}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="text-[11px] font-extrabold text-slate-500 mb-1">
                              文字起こし（直せます）
                            </p>
                            <textarea
                              value={p.statement}
                              rows={8}
                              data-testid="intake-statement"
                              onChange={(e) =>
                                patchProblem(item.id, p.id, { statement: e.target.value })
                              }
                              className="min-h-[44px] w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm bg-white focus:outline-none focus:border-blue-400"
                            />
                            {p.figureConditions && (
                              <p className="text-xs text-slate-600 mt-1">
                                図の条件: {p.figureConditions}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="grid sm:grid-cols-3 gap-2">
                          <label className="text-[11px] font-extrabold text-slate-500">
                            題名
                            <input
                              value={p.title}
                              data-testid="intake-title"
                              onChange={(e) =>
                                patchProblem(item.id, p.id, { title: e.target.value })
                              }
                              className="mt-1 min-h-[44px] w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-normal text-slate-800 bg-white focus:outline-none focus:border-blue-400"
                            />
                          </label>
                          <label className="text-[11px] font-extrabold text-slate-500">
                            分野
                            <input
                              value={p.fieldCandidate}
                              data-testid="intake-field"
                              list="intake-field-candidates"
                              onChange={(e) =>
                                patchProblem(item.id, p.id, { fieldCandidate: e.target.value })
                              }
                              className="mt-1 min-h-[44px] w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-normal text-slate-800 bg-white focus:outline-none focus:border-blue-400"
                            />
                          </label>
                          <label className="text-[11px] font-extrabold text-slate-500">
                            出典
                            <input
                              value={p.sourceCandidate}
                              data-testid="intake-source"
                              list="intake-source-candidates"
                              onChange={(e) =>
                                patchProblem(item.id, p.id, { sourceCandidate: e.target.value })
                              }
                              className="mt-1 min-h-[44px] w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm font-normal text-slate-800 bg-white focus:outline-none focus:border-blue-400"
                            />
                          </label>
                        </div>
                        {p.status !== 'done' && p.status !== 'generating' && (
                          confirmProblemId === p.id ? (
                            <div
                              className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2.5 space-y-2"
                              data-testid="intake-generate-confirm"
                            >
                              <p className="text-xs font-bold text-slate-700">
                                この問題の解説を生成します。今日の使用回数の目安 {usageToday} /{' '}
                                {EXPLANATION_API_DAILY_LIMIT}回
                              </p>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  data-testid="intake-generate-confirm-yes"
                                  onClick={() => {
                                    setConfirmProblemId(null);
                                    void generateOne(item, p);
                                  }}
                                  className="min-h-[44px] flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-lg cursor-pointer active:scale-[0.98]"
                                >
                                  生成する
                                </button>
                                <button
                                  type="button"
                                  data-testid="intake-generate-confirm-no"
                                  onClick={() => setConfirmProblemId(null)}
                                  className="min-h-[44px] flex-1 px-3 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-extrabold rounded-lg cursor-pointer active:scale-[0.98]"
                                >
                                  やめる
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid="intake-generate-btn"
                              onClick={() => {
                                setUsageToday(loadExplanationApiUsageToday());
                                setConfirmProblemId(p.id);
                              }}
                              className="min-h-[44px] w-full px-3 py-2.5 bg-blue-600 text-white text-sm font-extrabold rounded-xl flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
                            >
                              <Sparkles className="w-4 h-4" />
                              {p.status === 'failed' ? 'もう一度生成する' : 'APIで解説を作る'}
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <datalist id="intake-field-candidates">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <datalist id="intake-source-candidates">
            {sources.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
      </div>
    </div>
  );
};
