import React, { useState, useEffect, useCallback } from 'react';
import { 
  X, 
  Copy, 
  Check, 
  Maximize2, 
  Minimize2,
  BookOpen, 
  GraduationCap, 
  Hash, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw,
  Image as ImageIcon,
  Expand,
  Shrink,
  ExternalLink,
  Monitor,
  Eye,
  Sliders
} from 'lucide-react';
import { MathProblem, FigureMask, FigurePin, FigureStroke } from '../types';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { problemFigurePins } from '../lib/problemLoopExtras';
import { RenderMarkdown } from '../lib/math';
import FigureMaskImage from './FigureMaskImage';

interface ProblemFullscreenModalProps {
  isOpen: boolean;
  onClose: () => void;
  problem: MathProblem | null;
  onOpenLightbox?: (imgData: string, title: string) => void;
  onChangeFigureAnnotations?: (problemId: string, masks: FigureMask[], pins: FigurePin[], strokes: FigureStroke[]) => void;
}

export type ModalSizeMode = 'standard' | 'ultrawide' | 'edgetoedge';

interface ZoomPreset {
  percent: number;
  label: string;
  rem: number;
}

const ZOOM_PRESETS: ZoomPreset[] = [
  { percent: 100, label: '100%', rem: 1.15 },
  { percent: 130, label: '130%', rem: 1.45 },
  { percent: 160, label: '160%', rem: 1.85 },
  { percent: 200, label: '200%', rem: 2.3 },
  { percent: 250, label: '250%', rem: 2.9 },
  { percent: 300, label: '300%', rem: 3.5 },
  { percent: 360, label: '360%', rem: 4.2 },
  { percent: 420, label: '420%', rem: 4.9 },
  { percent: 500, label: '500%', rem: 5.8 },
];

export default function ProblemFullscreenModal({
  isOpen,
  onClose,
  problem,
  onOpenLightbox,
  onChangeFigureAnnotations,
}: ProblemFullscreenModalProps) {
  // Zoom level state (percentage 100% - 500%)
  const [zoomIndex, setZoomIndex] = useState<number>(3); // Default: 200% (2.3rem) for prominent display
  const [isCopied, setIsCopied] = useState(false);
  const [sizeMode, setSizeMode] = useState<ModalSizeMode>('ultrawide');
  const [isZenMode, setIsZenMode] = useState(false); // Ultra clean focus mode
  const [showEmbeddedImage, setShowEmbeddedImage] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const currentPreset = ZOOM_PRESETS[zoomIndex] || ZOOM_PRESETS[3];

  // Listen for native browser fullscreen changes
  useEffect(() => {
    function handleFullscreenChange() {
      setIsNativeFullscreen(!!document.fullscreenElement);
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Toggle browser hardware fullscreen (F11 / requestFullscreen)
  const toggleNativeFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.warn('Native fullscreen toggle error:', err);
    }
  }, []);

  // Step zoom in / out
  const handleZoomIn = useCallback(() => {
    setZoomIndex((prev) => Math.min(ZOOM_PRESETS.length - 1, prev + 1));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoomIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoomIndex(3); // Reset to 200%
  }, []);

  // Cycle window size mode
  const cycleSizeMode = useCallback(() => {
    setSizeMode((prev) => {
      if (prev === 'standard') return 'ultrawide';
      if (prev === 'ultrawide') return 'edgetoedge';
      return 'ultrawide';
    });
  }, []);

  // Keyboard shortcuts: Esc to close, +/- for zoom, F for size, Z for Zen focus
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        handleResetZoom();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        cycleSizeMode();
      } else if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        setIsZenMode((prev) => !prev);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, handleZoomIn, handleZoomOut, handleResetZoom, cycleSizeMode]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOpen]);

  const currentText = problem
    ? extractEffectiveProblemText(problem) || problem.problemText || problem.title || ''
    : '';

  // Copy to clipboard
  const handleCopyText = useCallback(async () => {
    if (!currentText) return;
    try {
      await navigator.clipboard.writeText(currentText);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.warn('Failed to copy problem text:', err);
    }
  }, [currentText]);

  if (!isOpen || !problem) return null;

  // Sizing styles depending on sizeMode
  const modalContainerClasses = (() => {
    switch (sizeMode) {
      case 'edgetoedge':
        return 'w-screen h-screen max-w-none max-h-none rounded-none p-3 sm:p-5 m-0 border-0';
      case 'standard':
        return 'max-w-5xl xl:max-w-6xl w-full h-[90vh] max-h-[92vh] rounded-3xl p-5 sm:p-7 border border-slate-200';
      case 'ultrawide':
      default:
        return 'max-w-[98vw] w-[98vw] h-[97vh] max-h-[98vh] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 border border-slate-200/90';
    }
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="大画面集中表示"
      className={`fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-md flex items-center justify-center animate-fadeIn ${
        sizeMode === 'edgetoedge' ? 'p-0' : 'p-1 sm:p-3'
      } [@media(orientation:landscape)_and_(max-height:900px)]:p-0`}
      onClick={onClose}
    >
      <div
        className={`bg-white shadow-2xl flex flex-col transition-all duration-200 ease-out ${modalContainerClasses} [@media(orientation:landscape)_and_(max-height:900px)]:w-screen [@media(orientation:landscape)_and_(max-height:900px)]:h-[100dvh] [@media(orientation:landscape)_and_(max-height:900px)]:max-w-none [@media(orientation:landscape)_and_(max-height:900px)]:max-h-none [@media(orientation:landscape)_and_(max-height:900px)]:rounded-none [@media(orientation:landscape)_and_(max-height:900px)]:p-2 [@media(orientation:landscape)_and_(max-height:900px)]:border-0`}
        style={
          {
            '--modal-font-size': `${currentPreset.rem}rem`,
          } as React.CSSProperties
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 sm:pb-3.5 border-b border-slate-200 shrink-0 [@media(orientation:landscape)_and_(max-height:900px)]:flex-nowrap [@media(orientation:landscape)_and_(max-height:900px)]:pb-1 [@media(orientation:landscape)_and_(max-height:900px)]:border-b-0">
          {/* Metadata Badges (Hidden in Zen Mode) */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap [@media(orientation:landscape)_and_(max-height:900px)]:hidden">
            <span className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-xl text-xs font-black shadow-2xs">
              <BookOpen className="w-4 h-4 text-blue-600" />
              <span>大画面集中表示</span>
            </span>

            {!isZenMode && problem.university && (
              <span className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 text-slate-800 border border-slate-200 rounded-xl text-xs font-bold">
                <GraduationCap className="w-3.5 h-3.5 text-slate-600" />
                <span>{problem.university}</span>
              </span>
            )}

            {!isZenMode && problem.field && (
              <span className="flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold">
                <Hash className="w-3.5 h-3.5 text-indigo-600" />
                <span>{problem.field}</span>
              </span>
            )}

            {!isZenMode && problem.title && problem.title !== '無題の問題' && (
              <span className="hidden lg:inline-flex items-center text-xs font-extrabold text-slate-500 border-l-2 border-slate-300 pl-2.5 truncate max-w-sm">
                {problem.title}
              </span>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap ml-auto">
            {/* Quick Preset Zoom Badges */}
            <div className="hidden md:flex items-center gap-1 bg-slate-50 p-1 rounded-xl border border-slate-200 text-xs font-extrabold [@media(orientation:landscape)_and_(max-height:900px)]:!hidden">
              {[
                { idx: 0, label: '100%' },
                { idx: 2, label: '160%' },
                { idx: 3, label: '200%' },
                { idx: 5, label: '300%' },
                { idx: 7, label: '420%' },
                { idx: 8, label: '500%' },
              ].map((p) => (
                <button
                  key={p.idx}
                  type="button"
                  onClick={() => setZoomIndex(p.idx)}
                  className={`min-h-[44px] px-2 py-1 rounded-lg transition-all cursor-pointer text-[11px] font-mono ${
                    zoomIndex === p.idx
                      ? 'bg-blue-600 text-white shadow-2xs font-bold'
                      : 'text-slate-600 hover:bg-white hover:text-blue-700'
                  }`}
                  title={`文字サイズを ${p.label} に変更`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Stepper Zoom Adjuster (A- / Current % / A+) */}
            <div className="flex items-center bg-slate-100 rounded-xl p-0.5 border border-slate-200 text-xs font-bold text-slate-700 shadow-2xs">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomIndex === 0}
                className="min-h-[44px] p-1 sm:px-2.5 sm:py-1 hover:bg-white rounded-lg transition-colors disabled:opacity-30 cursor-pointer flex items-center gap-0.5"
                title="文字を小さく ( - キー )"
              >
                <ZoomOut className="w-3.5 h-3.5 text-slate-600" />
                <span className="font-bold">A-</span>
              </button>

              <button
                type="button"
                onClick={handleResetZoom}
                className="min-h-[44px] px-2 py-1 font-mono text-xs font-extrabold text-blue-700 hover:bg-white rounded-lg transition-colors cursor-pointer"
                title="標準拡大率 (200%) にリセット ( 0 キー )"
              >
                {currentPreset.label}
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomIndex === ZOOM_PRESETS.length - 1}
                className="min-h-[44px] p-1 sm:px-2.5 sm:py-1 hover:bg-white rounded-lg transition-colors disabled:opacity-30 cursor-pointer flex items-center gap-0.5"
                title="文字をもっと大きく ( + キー )"
              >
                <ZoomIn className="w-3.5 h-3.5 text-blue-700" />
                <span className="font-bold text-blue-700">A+</span>
              </button>
            </div>

            {/* Window Size Mode Selector */}
            <button
              type="button"
              onClick={cycleSizeMode}
              className={`min-h-[44px] [@media(orientation:landscape)_and_(max-height:900px)]:hidden px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border shadow-2xs ${
                sizeMode === 'edgetoedge'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : sizeMode === 'ultrawide'
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
              title="画面サイズ切り替え (Fキー: 標準 ⇔ ウルトラ ⇔ 画面一杯)"
            >
              {sizeMode === 'edgetoedge' ? (
                <>
                  <Shrink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">画面一杯 (100%)</span>
                </>
              ) : sizeMode === 'ultrawide' ? (
                <>
                  <Expand className="w-3.5 h-3.5 text-blue-600" />
                  <span className="hidden sm:inline">ウルトラ全画面</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">標準カード</span>
                </>
              )}
            </button>

            {/* Hardware Browser Fullscreen API Toggle */}
            <button
              type="button"
              onClick={toggleNativeFullscreen}
              className={`min-h-[44px] [@media(orientation:landscape)_and_(max-height:900px)]:hidden p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border shadow-2xs ${
                isNativeFullscreen
                  ? 'bg-slate-900 text-amber-300 border-slate-800'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
              title={isNativeFullscreen ? "ブラウザ全画面を解除" : "ブラウザ全画面表示 (タブやタスクバーを隠してディスプレイ全面に表示)"}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{isNativeFullscreen ? "全画面解除" : "ディスプレイ全画面"}</span>
            </button>

            {/* Zen Focus Mode Toggle */}
            <button
              type="button"
              onClick={() => setIsZenMode((prev) => !prev)}
              className={`min-h-[44px] [@media(orientation:landscape)_and_(max-height:900px)]:hidden p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border shadow-2xs ${
                isZenMode
                  ? 'bg-purple-600 text-white border-purple-600'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
              title="集中表示モード (Zキー: メタデータを非表示にして問題文に極限没入)"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isZenMode ? "通常表示" : "極限集中"}</span>
            </button>

            {/* Copy Button */}
            <button
              type="button"
              onClick={handleCopyText}
              className={`min-h-[44px] [@media(orientation:landscape)_and_(max-height:900px)]:hidden px-2.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs border ${
                isCopied
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white hover:bg-slate-50 text-slate-700 hover:text-blue-700 border-slate-200'
              }`}
              title="問題文をクリップボードにコピー"
            >
              {isCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span className="hidden sm:inline">コピー完了！</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-blue-600" />
                  <span className="hidden sm:inline">コピー</span>
                </>
              )}
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-slate-100 text-slate-500 hover:text-slate-900 rounded-xl transition-colors cursor-pointer border border-transparent hover:border-slate-200"
              title="閉じる (Esc)" aria-label="閉じる (Esc)"
            >
              <X className="w-5 h-5 stroke-[2.2]" />
            </button>
          </div>
        </div>

        {/* Problem Title banner on mobile if long & not Zen mode */}
        {!isZenMode && problem.title && problem.title !== '無題の問題' && (
          <div className="lg:hidden pt-2 text-sm font-extrabold text-slate-700 shrink-0 [@media(orientation:landscape)_and_(max-height:900px)]:hidden">
            {problem.title}
          </div>
        )}

        {/* Problem Statement Body - Highly scalable font with CSS variable inheritance */}
        <div className="flex-1 my-2 sm:my-3 overflow-y-auto min-h-0 rounded-2xl bg-gradient-to-b from-slate-50/70 via-white to-slate-50/40 border border-slate-200/90 p-4 sm:p-8 md:p-12 shadow-inner [@media(orientation:landscape)_and_(max-height:900px)]:my-0 [@media(orientation:landscape)_and_(max-height:900px)]:p-3 [@media(orientation:landscape)_and_(max-height:900px)]:rounded-lg [@media(orientation:landscape)_and_(max-height:900px)]:border-0 [@media(orientation:landscape)_and_(max-height:900px)]:shadow-none">
          <div className="fullscreen-problem-content text-slate-900 font-sans tracking-wide max-w-none">
            {currentText ? (
              <RenderMarkdown 
                text={currentText} 
                className="space-y-4 font-sans leading-relaxed text-inherit w-full"
              />
            ) : (
              <p className="text-slate-500 text-center py-20 text-lg">（問題文が登録されていません）</p>
            )}
          </div>

          {/* Embedded Original Photo Preview (if toggled) */}
          {showEmbeddedImage && problem.problemFile?.data && (
            <div className="mt-8 pt-6 border-t border-slate-200">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-blue-600" />
                  <span>原本写真プレビュー</span>
                </span>
                {onOpenLightbox && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenLightbox(
                        problem.problemFile!.data,
                        problem.problemFile!.name || problem.title || '原本写真'
                      )
                    }
                    className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-bold cursor-pointer"
                  >
                    <span>ライトボックスで全画面表示</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div className="flex justify-center bg-slate-950/5 rounded-2xl p-4 border border-slate-200">
                <FigureMaskImage
                  problemId={problem.id}
                  masks={problem.figureMasks}
                  pins={problemFigurePins(problem.figurePins)}
                  strokes={problem.figureStrokes}
                  overlaySrc={problem.answerFigureFile?.data || undefined}
                  overlayAlt={problem.answerFigureFile?.name || '正解図'}
                  foldTools
                  onChangeAnnotations={onChangeFigureAnnotations}
                  src={problem.problemFile.data}
                  alt={problem.problemFile.name || '原本写真'}
                  onOpenLightbox={
                    onOpenLightbox
                      ? () =>
                          onOpenLightbox(
                            problem.problemFile!.data,
                            problem.problemFile!.name || problem.title || '原本写真'
                          )
                      : undefined
                  }
                />
              </div>
            </div>
          )}
        </div>

        {/* Attached Photo Preview / Quick Switch bar (if present) */}
        {!isZenMode && problem.problemFile?.data && (
          <div className="shrink-0 flex items-center justify-between p-2.5 sm:p-3 bg-slate-50/90 rounded-2xl border border-slate-200 text-xs gap-2 mb-2 [@media(orientation:landscape)_and_(max-height:900px)]:hidden">
            <span className="flex items-center gap-2 text-slate-700 font-bold truncate">
              <ImageIcon className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="truncate">原本写真・図表が添付されています</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowEmbeddedImage((prev) => !prev)}
                className={`min-h-[44px] px-3 py-1 rounded-xl font-bold transition-all cursor-pointer border text-xs ${
                  showEmbeddedImage
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {showEmbeddedImage ? '写真プレビューを閉じる' : '📷 写真を下に表示'}
              </button>
              {onOpenLightbox && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenLightbox(
                      problem.problemFile!.data,
                      problem.problemFile!.name || problem.title || '原本写真'
                    )
                  }
                  className="min-h-[44px] px-3 py-1 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl font-bold transition-all cursor-pointer shadow-2xs active:scale-95 text-xs"
                >
                  別窓で拡大
                </button>
              )}
            </div>
          </div>
        )}

        {/* Footer Guidance */}
        {!isZenMode && (
          <div className="shrink-0 pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 [@media(orientation:landscape)_and_(max-height:900px)]:hidden">
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <span className="font-medium">Esc / 枠外タップで閉じます</span>
              <span className="hidden sm:inline text-slate-300">|</span>
              <span className="hidden sm:inline font-mono text-[11px] text-slate-500">
                ショートカット: [+/-] 文字拡縮(最大500%) | [F] 画面サイズ | [Z] 集中モード
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-black rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              閉じる
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
