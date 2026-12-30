/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  diagnostics,
  DiagStateSnapshot,
  DiagEvent,
} from '../lib/diagnostics';
import {
  Activity,
  X,
  Copy,
  Trash2,
  Check,
  RefreshCw,
  Power,
  Clock,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

/** v148: 起動ボタンは下タブ「その他」シートへ移したため、開閉は App から受け取る（controlled）。 */
export const DiagnosticsPanel: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [snapshot, setSnapshot] = useState<DiagStateSnapshot | null>(null);
  const [isEnabled, setIsEnabled] = useState<boolean>(() => diagnostics.getIsEnabled());
  const [copied, setCopied] = useState(false);
  const [copyTextFallback, setCopyTextFallback] = useState<string | null>(null);

  // Reload snapshot from memory and localStorage
  const refreshSnapshot = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem('science_diag_log_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed) {
            setSnapshot(parsed);
            return;
          }
        }
      }
    } catch {
      // Fall back to in-memory snapshot
    }
    setSnapshot(diagnostics.getSnapshot());
  }, []);

  // When opening modal, refresh data
  useEffect(() => {
    if (open) {
      refreshSnapshot();
    }
  }, [open, refreshSnapshot]);

  const handleToggleEnabled = () => {
    const next = !isEnabled;
    setIsEnabled(next);
    diagnostics.setEnabled(next);
  };

  const handleClear = () => {
    diagnostics.clear();
    setSnapshot(diagnostics.getSnapshot());
    setCopyTextFallback(null);
  };

  const handleCopyLogs = async () => {
    const current = snapshot || diagnostics.getSnapshot();
    const textLines: string[] = [
      `=== SHISOU MATH DIAGNOSTIC LOG ===`,
      `ExportedAt: ${new Date().toISOString()}`,
      `Enabled: ${isEnabled}`,
      `LastSuccessOp: ${current.lastSuccessOp ? `${current.lastSuccessOp.op} @ ${current.lastSuccessOp.timeStr}` : 'none'}`,
      `PendingOpsCount: ${current.pendingOps.length}`,
      ...current.pendingOps.map(
        (p) => `  - [PENDING] ${p.op} (id: ${p.id}, started: ${new Date(p.startTs).toLocaleTimeString()})`
      ),
      `RenderCounts:`,
      ...Object.entries(current.renderCounts).map(([comp, count]) => `  ${comp}: ${count}`),
      `MemoMismatchCounts:`,
      `  total: ${current.memoMismatchCounts?.total || 0}`,
      ...Object.entries(current.memoMismatchCounts?.reasons || {})
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([reason, count]) => `  ${reason}: ${count}`),
      `RecentEvents (${current.events.length}):`,
      ...current.events
        .slice()
        .reverse()
        .map((e: DiagEvent) => {
          const dur = e.durationMs !== undefined ? ` (${e.durationMs}ms)` : '';
          const metaStr = e.meta ? ` | meta: ${JSON.stringify(e.meta)}` : '';
          return `[#${e.seq}] ${e.timeStr} [${e.phase.toUpperCase()}] ${e.op}${dur}${metaStr}`;
        }),
    ];

    const fullText = textLines.join('\n');
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      setCopyTextFallback(null);
    } catch {
      // Fallback: show in textarea for user manual copy
      setCopyTextFallback(fullText);
    }
  };

  return (
    <>
      {/* Non-blocking Diagnostic Panel（開く操作は「その他」シートの「診断ログ」から） */}
      {open && (
        <div
          id="shisou-diagnostics-panel"
          className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+3rem)] left-3 z-50 w-full max-w-[24rem] max-h-[50vh] bg-slate-900 text-slate-100 rounded-2xl shadow-2xl border border-slate-700 flex flex-col overflow-hidden text-xs font-mono animate-in slide-in-from-bottom-2 duration-150"
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 bg-slate-800/90 border-b border-slate-700/80 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-slate-200">診断モニター</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={refreshSnapshot}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors"
                title="ログ再読み込み" aria-label="ログ再読み込み"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors"
                title="閉じる" aria-label="閉じる"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Action Bar (Toggle, Copy, Clear) */}
          <div className="px-3 py-2 bg-slate-850 border-b border-slate-700/50 flex items-center justify-between gap-2 shrink-0 text-[11px]">
            <button
              type="button"
              onClick={handleToggleEnabled}
              className={`px-2 py-1 rounded-md font-bold flex items-center gap-1 border transition-colors ${
                isEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
            >
              <Power className="w-3 h-3" />
              <span>{isEnabled ? '記録中: ON' : '停止中: OFF'}</span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyLogs}
                className="px-2 py-1 rounded-md bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 font-bold flex items-center gap-1 transition-colors"
                title="診断ログをクリップボードにコピー"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'コピー完了' : 'コピー'}</span>
              </button>

              <button
                type="button"
                onClick={handleClear}
                className="px-2 py-1 rounded-md bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-500/30 transition-colors"
                title="ログ消去" aria-label="ログ消去"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Fallback Copy Textarea (if clipboard permission is restricted on iOS Safari) */}
          {copyTextFallback && (
            <div className="p-2 bg-slate-950 border-b border-slate-700 shrink-0">
              <div className="text-[10px] text-amber-300 mb-1 flex items-center justify-between">
                <span>👇 下のテキストを手動で全選択してコピーしてください</span>
                <button
                  type="button"
                  onClick={() => setCopyTextFallback(null)}
                  className="text-slate-400 hover:text-white"
                 aria-label="閉じる">
                  ✕
                </button>
              </div>
              <textarea
                readOnly
                rows={3}
                value={copyTextFallback}
                className="w-full text-[10px] bg-slate-900 text-slate-200 p-1.5 rounded border border-slate-700 focus:outline-none select-all"
                onFocus={(e) => e.target.select()}
              />
            </div>
          )}

          {/* Scrollable Content Body */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
            {/* Status Summary */}
            <div className="space-y-1.5 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" /> 最後に正常終了:
                </span>
                <span className="font-bold text-slate-200 truncate max-w-[150px]">
                  {snapshot?.lastSuccessOp ? `${snapshot.lastSuccessOp.op} (${snapshot.lastSuccessOp.timeStr})` : 'なし'}
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 text-amber-400" /> 未完了(Pending):
                </span>
                <span className={`font-bold ${snapshot && snapshot.pendingOps.length > 0 ? 'text-amber-300' : 'text-slate-400'}`}>
                  {snapshot?.pendingOps.length || 0} 件
                </span>
              </div>
              {snapshot && snapshot.pendingOps.length > 0 && (
                <div className="mt-1 pl-4 space-y-0.5 text-[10px] text-amber-200">
                  {snapshot.pendingOps.map((p) => (
                    <div key={p.id} className="truncate">
                      • {p.op} (開始: {new Date(p.startTs).toLocaleTimeString()})
                    </div>
                  ))}
                </div>
              )}

              {/* Render Counts */}
              <div className="pt-1.5 border-t border-slate-800/80">
                <div className="text-[10px] text-slate-400 mb-1 font-bold">描画回数 (Render Counts):</div>
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  {snapshot && Object.keys(snapshot.renderCounts).length > 0 ? (
                    Object.entries(snapshot.renderCounts).map(([name, count]) => (
                      <div key={name} className="flex justify-between bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                        <span className="text-slate-400 truncate">{name}:</span>
                        <span className="font-bold text-slate-200">{count}</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-slate-500 col-span-2">記録なし</div>
                  )}
                </div>
              </div>

              {/* Memo Mismatch Counts */}
              <div className="pt-1.5 border-t border-slate-800/80">
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1 font-bold">
                  <span>Memo不一致 (Mismatch):</span>
                  <span className="font-mono text-slate-200">total: {snapshot?.memoMismatchCounts?.total || 0}</span>
                </div>
                <div className="space-y-0.5 text-[10px] max-h-28 overflow-y-auto pr-0.5 scrollbar-thin">
                  {snapshot?.memoMismatchCounts?.reasons &&
                  Object.entries(snapshot.memoMismatchCounts.reasons).filter(([, c]) => c > 0).length > 0 ? (
                    Object.entries(snapshot.memoMismatchCounts.reasons)
                      .filter(([, count]) => count > 0)
                      .sort((a, b) => b[1] - a[1])
                      .map(([reason, count]) => (
                        <div key={reason} className="flex justify-between bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800 font-mono">
                          <span className="text-amber-300/90 truncate mr-1">{reason}:</span>
                          <span className="font-bold text-slate-200">{count}</span>
                        </div>
                      ))
                  ) : (
                    <div className="text-slate-500 text-[10px]">不一致記録なし</div>
                  )}
                </div>
              </div>
            </div>

            {/* Event Log Stream */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5 font-bold">
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" /> イベント履歴 ({snapshot?.events.length || 0} 件)
                </span>
                <span>新しい順</span>
              </div>

              <div className="space-y-1">
                {snapshot && snapshot.events.length > 0 ? (
                  snapshot.events
                    .slice()
                    .reverse()
                    .map((ev: DiagEvent) => {
                      const isErr = ev.phase === 'error';
                      const isEnd = ev.phase === 'end';
                      const isStart = ev.phase === 'start';

                      return (
                        <div
                          key={ev.seq}
                          className={`p-1.5 rounded-lg border text-[10px] ${
                            isErr
                              ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                              : isEnd
                              ? 'bg-slate-950/70 border-slate-800 text-slate-300'
                              : isStart
                              ? 'bg-blue-950/30 border-blue-900/50 text-blue-200'
                              : 'bg-slate-950/40 border-slate-850 text-slate-400'
                          }`}
                        >
                          <div className="flex items-center justify-between font-bold">
                            <span className="flex items-center gap-1 truncate">
                              <span className="text-[9px] text-slate-500">#{ev.seq}</span>
                              <span
                                className={`px-1 py-0.2 rounded text-[8.5px] uppercase ${
                                  isErr
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : isEnd
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : isStart
                                    ? 'bg-blue-500/20 text-blue-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {ev.phase}
                              </span>
                              <span className="truncate">{ev.op}</span>
                            </span>
                            <span className="text-[9px] text-slate-500 shrink-0 ml-1">
                              {ev.durationMs !== undefined ? `${ev.durationMs}ms` : ev.timeStr}
                            </span>
                          </div>

                          {ev.meta && Object.keys(ev.meta).length > 0 && (
                            <div className="mt-0.5 text-[9px] text-slate-400 font-mono break-all line-clamp-2">
                              {JSON.stringify(ev.meta)}
                            </div>
                          )}
                        </div>
                      );
                    })
                ) : (
                  <div className="text-center py-4 text-slate-500 text-[11px]">
                    イベントはまだ記録されていません
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
