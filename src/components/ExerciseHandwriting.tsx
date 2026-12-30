/**
 * v331: メモ演習・本番セットの手書き枠。
 * 各問に手書きボタンを持ち、書いた線は問題ごとにこの端末内
 * (IndexedDB) だけに保存する。同期はしない (線データが大きいため)。
 * セットが変わったら (問題の並びが変わったら) 前の手書きは使わない。
 * 送る時は手書き全部を1枚画像にしてコピーし、プロンプト入力済みで AI Studio を開く（v382）。
 * まとめて貼れない端末向けに1問だけのコピーも用意する。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import HandwrittenCanvasModal, {
  CanvasViewState,
  ExerciseTimerDisplay,
  ExportRect,
  Stroke,
  renderHandwritingCombinedCanvas,
  renderHandwritingPngCanvas,
} from './HandwrittenCanvasModal';
import { FilePayload, MathProblem } from '../types';
import { dexieGetCollectionRow, dexiePutCollectionRow } from '../lib/dexieStore';
import { extractEffectiveBreakthroughPoint, extractEffectiveProblemText } from '../lib/problemUtils';
import { buildAiStudioPromptUrl, openAiStudioNewChat, openAiStudioWithPrompt } from '../lib/aiStudioLink';
import { layoutCombinedCanvas, planCopyAllImages } from '../lib/copyAllHandwriting';
import { copyTextToClipboard } from '../lib/memoExerciseStorage';

const STORAGE_KEY = 'science_exercise_handwriting';

interface StoredKind {
  fingerprint: string;
  slots: Record<string, string>;
}

type StoredAll = Record<string, StoredKind>;

async function loadAll(): Promise<StoredAll> {
  try {
    const row = await dexieGetCollectionRow(STORAGE_KEY);
    if (!row) return {};
    const parsed = JSON.parse(row.json);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveKind(kind: string, value: StoredKind): Promise<void> {
  try {
    const all = await loadAll();
    all[kind] = value;
    await dexiePutCollectionRow(STORAGE_KEY, JSON.stringify(all), Object.keys(value.slots).length);
  } catch {
    // 保存できなくても画面上の手書きは残る
  }
}

interface SlotData {
  strokes: Stroke[];
  rects: ExportRect[];
  view: CanvasViewState | null;
}

function parseSlot(raw: string | undefined): SlotData {
  if (!raw) return { strokes: [], rects: [], view: null };
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return { strokes: parsed, rects: [], view: null };
    return {
      strokes: parsed.strokesData ? JSON.parse(parsed.strokesData) : [],
      rects: Array.isArray(parsed.rects) ? parsed.rects : [],
      view: parsed.view ?? null,
    };
  } catch {
    return { strokes: [], rects: [], view: null };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface ExerciseHandwriting {
  hasHandwriting: (sub: string, problemId: string) => boolean;
  openHandwriting: (sub: string, problem: MathProblem, label: string) => void;
  copyOne: (sub: string, problem: MathProblem, index: number, label: string) => Promise<void>;
  copyAll: (sub: string, promptText: string, label: string) => Promise<void>;
  /** v410: プロンプト文字だけコピー（AI Studioは開かない） */
  copyPromptOnly: (promptText: string) => Promise<void>;
  /** v410: 手書き全部を1枚画像にしてコピーだけ（AI Studioは開かない） */
  copyHandwritingOnly: (sub: string, label: string) => Promise<void>;
  /** 添削記録に残す用の手書き画像 (写真と同じ扱い。白背景で軽いJPEG) */
  getPhotoPayloads: (sub: string, label: string, onlyProblemId?: string) => { photo: FilePayload; problemId: string }[];
  /** 現在の問題分の手書きを全部消す（終了・問題を替えた時。同じ問題の再開で復活させない） */
  clearHandwriting: () => void;
  feedback: string;
  modal: React.ReactNode;
}

export function useExerciseHandwriting(
  kind: string,
  problems: MathProblem[],
  exerciseTimer?: ExerciseTimerDisplay | null,
  options?: { hideSpoilers?: boolean },
): ExerciseHandwriting {
  const fingerprint = problems.map((p) => p.id).join(',');
  const [slots, setSlots] = useState<Record<string, string>>({});
  const [openTarget, setOpenTarget] = useState<{ sub: string; problem: MathProblem; label: string } | null>(null);
  const [feedback, setFeedback] = useState('');
  // v342: 「コピーしました」等は数秒で自動で消す (画面下に出続けないように)
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 4000);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  const slotsRef = useRef<Record<string, string>>({});
  slotsRef.current = slots;
  const loadedFingerprintRef = useRef<string>('');
  const clearedFingerprintRef = useRef<string | null>(null);

  useEffect(() => {
    if (!fingerprint || loadedFingerprintRef.current === fingerprint) return;
    loadedFingerprintRef.current = fingerprint;
    let cancelled = false;
    loadAll().then((all) => {
      if (cancelled) return;
      if (clearedFingerprintRef.current === fingerprint) {
        setSlots({});
        return;
      }
      const stored = all[kind];
      if (stored && stored.fingerprint === fingerprint) {
        setSlots(stored.slots || {});
      } else {
        setSlots({});
      }
    });
    return () => { cancelled = true; };
  }, [kind, fingerprint]);

  const persist = useCallback((next: Record<string, string>) => {
    setSlots(next);
    void saveKind(kind, { fingerprint, slots: next });
  }, [kind, fingerprint]);

  const clearHandwriting = useCallback(() => {
    clearedFingerprintRef.current = fingerprint;
    setSlots({});
    slotsRef.current = {};
    void saveKind(kind, { fingerprint, slots: {} });
  }, [kind, fingerprint]);

  const hasHandwriting = useCallback((sub: string, problemId: string) => {
    return parseSlot(slots[`${sub}:${problemId}`]).strokes.length > 0;
  }, [slots]);

  const getSlot = useCallback((sub: string, problemId: string): SlotData => {
    return parseSlot(slotsRef.current[`${sub}:${problemId}`]);
  }, []);

  // v333: メモは四角を縦にくっつけて1枚、答案は四角ごとに別々の画像
  const canvasesFor = useCallback((sub: string, problemId: string): HTMLCanvasElement[] => {
    const slot = getSlot(sub, problemId);
    if (slot.strokes.length === 0) return [];
    if (slot.rects.length === 0) {
      const canvas = renderHandwritingPngCanvas(slot.strokes, smoothingOn());
      return canvas ? [canvas] : [];
    }
    if (sub === 'memo') {
      const canvas = renderHandwritingCombinedCanvas(slot.strokes, smoothingOn(), slot.rects);
      return canvas ? [canvas] : [];
    }
    return slot.rects
      .map((r) => renderHandwritingPngCanvas(slot.strokes, smoothingOn(), r))
      .filter((c): c is HTMLCanvasElement => !!c);
  }, [getSlot]);

  const smoothingOn = () => {
    try {
      return localStorage.getItem('pen_weak_smoothing') !== 'off';
    } catch {
      return true;
    }
  };

  const copyOne = useCallback(async (sub: string, problem: MathProblem, index: number, label: string) => {
    const canvases = canvasesFor(sub, problem.id);
    if (canvases.length === 0) {
      setFeedback(`第${index + 1}問の${label}はまだ書かれていません`);
      return;
    }
    try {
      if (canvases.length === 1) {
        const blobPromise = new Promise<Blob>((resolve, reject) =>
          canvases[0].toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png failed'))), 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
      } else {
        const html = canvases
          .map((canvas, i) => `<div>第${index + 1}問の${escapeHtml(label)}（${i + 1}）</div><div><img src="${canvas.toDataURL('image/png')}"></div>`)
          .join('');
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([`第${index + 1}問の${label}${canvases.length}枚`], { type: 'text/plain' }),
          }),
        ]);
      }
      setFeedback(`第${index + 1}問の${label}${canvases.length > 1 ? `${canvases.length}枚` : ''}をコピーしました。AI Studioで入力欄を長押し→ペースト`);
      openAiStudioNewChat();
    } catch {
      setFeedback('画像のコピーができませんでした');
    }
  }, [canvasesFor]);

  // v382: 旧方式（data URL入りHTMLを text/html でコピー）は AI Studio の貼り付けで
  // 画像が落ちて文字だけになった。手書き全部を見出し付きで縦に繋いだ1枚画像を
  // image/png でコピーし、プロンプトは ?prompt= で入力済みにして開く。
  // 白紙の問題があっても書けた分だけでコピーする（全問白紙の時だけ止める）。
  const buildCombinedHandwriting = useCallback((sub: string, label: string) => {
    const canvasesByProblem = problems.map((problem) => canvasesFor(sub, problem.id));
    const plan = planCopyAllImages(canvasesByProblem.map((c) => c.length), label);
    if (plan.images.length === 0) return null;
    const missingNote = plan.missing.length > 0
      ? `（${plan.missing.map((n) => `第${n}問`).join('・')}は白紙のため除きました）`
      : '';
    const canvases = plan.images.map(({ index, part }) => canvasesByProblem[index][part]);
    const layout = layoutCombinedCanvas(canvases.map((c) => ({ width: c.width, height: c.height })));
    const combined = document.createElement('canvas');
    combined.width = layout.width;
    combined.height = layout.height;
    const ctx = combined.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, combined.width, combined.height);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 40px sans-serif';
    ctx.textBaseline = 'middle';
    plan.images.forEach(({ heading }, i) => {
      const placement = layout.placements[i];
      ctx.fillText(heading, placement.x, placement.headingY + 36);
      ctx.drawImage(canvases[i], placement.x, placement.y, placement.width, placement.height);
    });
    return { combined, missingNote };
  }, [canvasesFor, problems]);

  const copyCanvasImage = useCallback(async (canvas: HTMLCanvasElement) => {
    const blobPromise = new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png failed'))), 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
  }, []);

  const copyAll = useCallback(async (sub: string, promptText: string, label: string) => {
    const built = buildCombinedHandwriting(sub, label);
    if (!built) {
      setFeedback(`${label}がまだ書かれていません`);
      return;
    }
    const { combined, missingNote } = built;
    // プロンプトが長すぎてURLに入らない時は、文字をコピーして開く従来形に切り替える
    if (!buildAiStudioPromptUrl(promptText)) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([promptText], { type: 'text/plain' }),
          }),
        ]);
        setFeedback(`プロンプトが長すぎるので文字をコピーしました。AI Studioで貼ってから、手書きは「手書きだけコピー」で貼ってください${missingNote}`);
        openAiStudioNewChat();
      } catch {
        setFeedback('まとめてのコピーができませんでした。「プロンプトだけコピー」と「手書きだけコピー」で分けて貼ってください');
      }
      return;
    }
    try {
      await copyCanvasImage(combined);
      setFeedback(`プロンプトは入力済みです。入力欄に手書き画像を貼って送信してください${missingNote}`);
      openAiStudioWithPrompt(promptText);
    } catch {
      setFeedback('まとめてのコピーができませんでした。「プロンプトだけコピー」と「手書きだけコピー」で分けて貼ってください');
    }
  }, [buildCombinedHandwriting, copyCanvasImage]);

  // v410: 一括で貼れない時の逃げ道。プロンプトと手書きを分けてコピーできる。
  const copyPromptOnly = useCallback(async (promptText: string) => {
    const ok = await copyTextToClipboard(promptText);
    setFeedback(ok
      ? 'プロンプトをコピーしました。AI Studioの入力欄に貼ってください'
      : 'プロンプトのコピーができませんでした');
  }, []);

  const copyHandwritingOnly = useCallback(async (sub: string, label: string) => {
    const built = buildCombinedHandwriting(sub, label);
    if (!built) {
      setFeedback(`${label}がまだ書かれていません`);
      return;
    }
    try {
      await copyCanvasImage(built.combined);
      setFeedback(`${label}を1枚画像でコピーしました。AI Studioの入力欄に貼ってください${built.missingNote}`);
    } catch {
      setFeedback('手書き画像のコピーができませんでした');
    }
  }, [buildCombinedHandwriting, copyCanvasImage]);

  const getPhotoPayloads = useCallback((sub: string, label: string, onlyProblemId?: string) => {
    const result: { photo: FilePayload; problemId: string }[] = [];
    problems.forEach((problem, index) => {
      if (onlyProblemId && problem.id !== onlyProblemId) return;
      const canvases = canvasesFor(sub, problem.id);
      canvases.forEach((canvas, part) => {
        // 保存用は幅1400pxまで落としてJPEGにする (白背景に線だけなので写真より軽い)
        let out: HTMLCanvasElement = canvas;
        if (canvas.width > 1400) {
          out = document.createElement('canvas');
          out.width = 1400;
          out.height = Math.round((canvas.height * 1400) / canvas.width);
          const ctx = out.getContext('2d');
          if (!ctx) return;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, out.width, out.height);
          ctx.drawImage(canvas, 0, 0, out.width, out.height);
        }
        result.push({
          problemId: problem.id,
          photo: {
            name: `第${index + 1}問_${label}${canvases.length > 1 ? `（${part + 1}）` : ''}.jpg`,
            mimeType: 'image/jpeg',
            data: out.toDataURL('image/jpeg', 0.85),
          },
        });
      });
    });
    return result;
  }, [canvasesFor, problems]);

  const modal = openTarget ? (
    <HandwrittenCanvasModal
      isOpen
      isScratchpad
      hideSaveButton
      title={`${openTarget.label}: ${openTarget.problem.title || ''}`}
      initialStrokesData={(() => {
        const slot = parseSlot(slots[`${openTarget.sub}:${openTarget.problem.id}`]);
        return slot.strokes.length > 0 ? JSON.stringify(slot.strokes) : null;
      })()}
      initialExportRects={parseSlot(slots[`${openTarget.sub}:${openTarget.problem.id}`]).rects}
      initialViewState={parseSlot(slots[`${openTarget.sub}:${openTarget.problem.id}`]).view}
      combineExportRects={openTarget.sub === 'memo'}
      exerciseTimer={exerciseTimer ?? null}
      memoPreview={openTarget.sub === 'answer'
        ? { strokes: parseSlot(slots[`memo:${openTarget.problem.id}`]).strokes }
        : null}
      problemInfo={{
        university: openTarget.problem.university,
        field: openTarget.problem.field,
        text: extractEffectiveProblemText(openTarget.problem) || openTarget.problem.problemText || openTarget.problem.title,
        image: null,
        breakthroughPoint: options?.hideSpoilers ? '' : extractEffectiveBreakthroughPoint(openTarget.problem),
        explanation: options?.hideSpoilers ? '' : openTarget.problem.analysisResult,
      }}
      onClose={(payload) => {
        const key = `${openTarget.sub}:${openTarget.problem.id}`;
        const next = { ...slotsRef.current };
        if (payload) {
          // 書いてた状態 (線・囲んだ範囲・位置・倍率・ペン) を演習中は維持する
          next[key] = JSON.stringify({
            strokesData: payload.strokesData,
            rects: payload.exportRects ?? [],
            view: payload.viewState ?? null,
          });
        }
        persist(next);
        setOpenTarget(null);
      }}
    />
  ) : null;

  return {
    hasHandwriting,
    openHandwriting: (sub, problem, label) => setOpenTarget({ sub, problem, label }),
    copyOne,
    copyAll,
    copyPromptOnly,
    copyHandwritingOnly,
    getPhotoPayloads,
    clearHandwriting,
    feedback,
    modal,
  };
}
