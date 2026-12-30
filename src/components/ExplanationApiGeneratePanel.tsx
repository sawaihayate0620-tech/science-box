/**
 * 「APIで解説を作る」主ボタンと状態表示（v295・解説生成API化 第1段）。
 *
 * 問題詳細の解説なしカードと、解説取り込みモーダルの一番上で共用する。
 * 生成結果は実パーサで検証してから既存の解説の取り込み箱へ積む
 * （重複は確認待ち、新規は自動取り込み。既存の流れそのまま）。
 * キーは判定用に端末保存されている Math プロジェクトのキーを流用する。
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import type { MathProblem } from '../types';
import { getStoredDecisionApiKey } from '../lib/decisionClient';
import type { ExplanationInboxContext } from '../lib/explanationInbox';
import {
  EXPLANATION_API_DAILY_LIMIT,
  loadExplanationApiUsageToday,
  runExplanationGeneration,
  validateGeneratedExplanation,
} from '../lib/explanationGenerationApi';
import type { MuseExplanationInboxItem } from '../lib/musePatrol';

interface ExplanationApiGeneratePanelProps {
  problem: MathProblem;
  inboxContext: ExplanationInboxContext;
  onAddExplanationInboxItem: (item: MuseExplanationInboxItem) => void;
}

export const ExplanationApiGeneratePanel: React.FC<
  ExplanationApiGeneratePanelProps
> = ({ problem, inboxContext, onAddExplanationInboxItem }) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [usageToday, setUsageToday] = useState<number>(() =>
    loadExplanationApiUsageToday()
  );
  // 押したら即送信せず、確認を1回挟む（2026-12-14 本人決定）
  const [confirming, setConfirming] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const handleGenerate = async () => {
    if (isGenerating) return;
    setConfirming(false);
    setError(null);
    setDoneMessage(null);
    const apiKey = getStoredDecisionApiKey();
    if (!apiKey) {
      setError(
        '判定用（Mathプロジェクト）のAPIキーが未設定です。管理画面の「APIキー」欄（Mathプロジェクト用）で設定すると、ここでも使えます。'
      );
      return;
    }
    setIsGenerating(true);
    setElapsedSec(0);
    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    try {
      const markdown = await runExplanationGeneration(apiKey, problem);
      const validation = validateGeneratedExplanation(
        problem,
        markdown,
        inboxContext
      );
      if (validation.ok === false) {
        setError(validation.reason);
        return;
      }
      onAddExplanationInboxItem(validation.item);
      setDoneMessage(
        validation.action === 'duplicate'
          ? '解説ができました。取り込み箱に入れたので、ホームか問題一覧の確認カードで「既存を上書き」を選んでください。'
          : '解説ができました。取り込み箱に入れたので、自動で取り込まれます。'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '解説生成に失敗しました。');
    } finally {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsGenerating(false);
      setUsageToday(loadExplanationApiUsageToday());
    }
  };

  return (
    <div className="space-y-2" data-testid="explanation-api-generate-panel">
      <button
        type="button"
        id="api-generate-explanation-btn"
        onClick={() => {
          setError(null);
          setDoneMessage(null);
          setUsageToday(loadExplanationApiUsageToday());
          setConfirming(true);
        }}
        disabled={isGenerating || confirming}
        className="w-full px-4 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-extrabold rounded-xl shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99]"
      >
        <Sparkles className="w-4 h-4 shrink-0" />
        <span>
          {isGenerating
            ? `解説を生成中… ${elapsedSec}秒`
            : 'APIで解説を作る'}
        </span>
      </button>
      <p className="text-[11px] text-slate-500 leading-relaxed">
        保存済みの生成指示文で、この問題文だけを送って6章解説を作ります（今日の使用回数の目安:{' '}
        {usageToday} / {EXPLANATION_API_DAILY_LIMIT}回）。
        無料枠では、送信した内容がGoogleの製品改善に使われる条件があります。
      </p>
      {confirming && !isGenerating && (
        <div
          className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2.5 space-y-2"
          data-testid="explanation-api-generate-confirm"
        >
          <p className="text-xs font-bold text-slate-700 leading-relaxed">
            この問題の解説を生成します。今日の使用回数の目安 {usageToday} /{' '}
            {EXPLANATION_API_DAILY_LIMIT}回
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="explanation-api-generate-confirm-yes"
              onClick={handleGenerate}
              className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-lg cursor-pointer active:scale-[0.98] transition-all"
            >
              生成する
            </button>
            <button
              type="button"
              data-testid="explanation-api-generate-confirm-no"
              onClick={() => setConfirming(false)}
              className="flex-1 px-3 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-extrabold rounded-lg cursor-pointer active:scale-[0.98] transition-all"
            >
              やめる
            </button>
          </div>
        </div>
      )}
      {error && (
        <p
          className="flex items-start gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"
          data-testid="explanation-api-generate-error"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </p>
      )}
      {doneMessage && (
        <p
          className="flex items-start gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2"
          data-testid="explanation-api-generate-done"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{doneMessage}</span>
        </p>
      )}
    </div>
  );
};
