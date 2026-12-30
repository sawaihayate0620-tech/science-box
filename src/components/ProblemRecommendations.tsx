/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * 問題詳細画面のおすすめブロック（AI不使用・ローカル類似度計算）
 * - 類題検索（見た目＝問題文 / 解法＝突破口・戦略、モード切替、重複警告つき）
 * - この問題に効きそうなメタ解法（同タグ＋トリガー一致、理由つき）
 * - 関係する経験則ノート（タグ・キーワード一致、理由つき）
 */

import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  KeyRound,
  Lightbulb,
  Loader2,
  Notebook,
  Search,
  Sparkles,
} from 'lucide-react';
import type { CrossProblemNote, DecisionRefinedItem, DecisionRefinement, MathProblem, SimilarRefinedItem, SimilarRefinement } from '../types';
import {
  getStoredDecisionApiKey,
  groupSimilarRefinedItems,
  hashText,
  isAskMatch,
  isSkeletonMatch,
  prepareSimilarCandidate,
  prepareSimilarTarget,
  refineMetaRuleCandidates,
  prepareRefinementInput,
  refineSimilarProblems,
  RULE_SHAPE_VERSION,
  SIMILAR_NO_MATCH_THRESHOLD,
  SIMILAR_SHAPE_VERSION,
} from '../lib/decisionClient';
import { RenderMarkdown } from '../lib/math';
import { ApiKeySettingsGuide } from './ApiKeySettings';
import { parseProblemFields } from '../lib/tagUtils';
import { getMasteryStatus, MASTERY_CONFIGS } from '../lib/masteryUtils';
import {
  findSimilarProblems,
  problemExcerpt,
  problemStatementText,
  recommendMetaRuleCandidates,
  recommendMetaRules,
  recommendNotesForProblem,
  truncateMarkdownSafe,
  type SimilarMode,
  type SimilarProblemResult,
} from '../lib/similarityUtils';
import { splitMetaSolutionRules } from '../lib/metaRules';
import { extractEffectiveMetaSolutionRule, isLegacyFallbackMetaRule } from '../lib/problemUtils';

interface ProblemRecommendationsProps {
  problem: MathProblem;
  problems: MathProblem[];
  notes: CrossProblemNote[];
  onSelectProblem: (problemId: string) => void;
  onOpenNote: (noteId: string) => void;
  onSaveDecisionRefinement?: (refinement: DecisionRefinement | undefined) => void;
  onSaveSimilarRefinement?: (refinement: SimilarRefinement | undefined) => void;
}

/** APIキー入力欄は管理画面に一本化（v296）。ここは誘導だけ */
function DecisionKeySetupBox({ onClose }: { onClose: () => void }) {
  return (
    <div className="p-3 bg-violet-50/60 border border-violet-200 rounded-xl space-y-2" data-testid="decision-key-guide">
      <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
        <KeyRound className="w-3.5 h-3.5 text-violet-600" />
        <span>AI精査を使うにはGemini APIキーが必要です</span>
      </p>
      <p className="text-[10.5px] text-slate-500">
        キーの設定は管理画面の「APIキー」欄に一本化しました（Mathプロジェクト用）。キーはこの端末にだけ保存され、同期されません。
      </p>
      <div className="flex items-center gap-2">
        <ApiKeySettingsGuide label="管理画面で設定する" />
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-bold text-slate-500 hover:text-slate-600 px-2 py-2 cursor-pointer"
        >
          閉じる
        </button>
      </div>
    </div>
  );
}

function scorePercent(score: number): string {
  return `${Math.round(Math.min(1, score) * 100)}%`;
}

export const ProblemRecommendations = memo(function ProblemRecommendations({
  problem,
  problems,
  notes,
  onSelectProblem,
  onOpenNote,
  onSaveDecisionRefinement,
  onSaveSimilarRefinement,
}: ProblemRecommendationsProps) {
  // 最初は畳んで1行（v363）。開閉は端末に覚えて次も同じ状態にする。
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('science_recommendations_open') === '1';
    } catch {
      return false;
    }
  });
  const toggleOpen = () => {
    setIsOpen((v) => {
      try {
        localStorage.setItem('science_recommendations_open', v ? '0' : '1');
      } catch {}
      return !v;
    });
  };
  const [mode, setMode] = useState<SimilarMode>('surface');

  const similarSurface = useMemo(
    () => (mode === 'surface' ? findSimilarProblems(problem, problems, 'surface', 10) : []),
    [problem, problems, mode]
  );
  const metaRules = useMemo(
    () => recommendMetaRules(problem, problems, 5),
    [problem, problems]
  );

  // --- Gemini Decision によるAI精査（オンデマンドのみ） ---
  const refinement = problem.decisionRefinement;
  const refinementValid =
    !!refinement &&
    refinement.statementHash === prepareRefinementInput(problem).contentHash &&
    refinement.shapeVersion === RULE_SHAPE_VERSION;
  const refinedItems = refinementValid
    ? (refinement?.items ?? []).filter((it) => problems.some((p) => p.id === it.sourceProblemId))
    : [];
  const refinedMain = refinedItems.filter((it) => it.probability >= 0.5);
  const refinedHeld = refinedItems.filter((it) => it.probability < 0.5);

  const [judging, setJudging] = useState(false);
  const [judgeError, setJudgeError] = useState<string | null>(null);
  const [showHeld, setShowHeld] = useState(false);
  // メタ解法ルールカードの全文展開状態（キー: `${出典問題ID}:${ルール番号}`、複数同時展開可）
  const [expandedMetaRules, setExpandedMetaRules] = useState<ReadonlySet<string>>(new Set());
  const toggleMetaRuleExpanded = (key: string) => {
    setExpandedMetaRules((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  // 類題カードの問題文全文展開状態（キー: `similar:${問題ID}`、メタ解法側とは名前空間を分離。複数同時展開可）
  const [expandedSimilar, setExpandedSimilar] = useState<ReadonlySet<string>>(new Set());
  const toggleSimilarExpanded = (key: string) => {
    setExpandedSimilar((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  /** 精査キャッシュは全文を持たないため、出典問題のルール文を再分割してこのルールの全文を取り直す */
  const refinedRuleFullText = (it: DecisionRefinedItem): string | null => {
    const source = problems.find((p) => p.id === it.sourceProblemId);
    if (!source) return null;
    let metaRule = extractEffectiveMetaSolutionRule(source) || '';
    if (isLegacyFallbackMetaRule(metaRule)) metaRule = '';
    if (!metaRule) return null;
    const rules = splitMetaSolutionRules(metaRule);
    return rules[it.ruleIndex ?? 0]?.text ?? null;
  };
  const apiKeySet = !!getStoredDecisionApiKey();
  // APIキー設定フォームはおすすめブロック上部の共通アクション行に出す（メタ解法・類題で共用）
  const [showTopKeyForm, setShowTopKeyForm] = useState(false);

  // --- 類題検索（解法モード）のAI精査（フェーズ4b・オンデマンドのみ） ---
  const [similarJudging, setSimilarJudging] = useState(false);
  const [similarJudgeError, setSimilarJudgeError] = useState<string | null>(null);
  const [showSimilarRest, setShowSimilarRest] = useState(false);

  // v276: 30件プールは解法モードの時だけ計算する（表示初期は見た目モード）。
  // 解法モードの表示10件はこのプールの先頭を再利用し、二重計算しない。
  const similarPool = useMemo(
    () => (mode === 'solution' ? findSimilarProblems(problem, problems, 'solution', 30) : []),
    [problem, problems, mode]
  );
  const similar = mode === 'solution' ? similarPool.slice(0, 10) : similarSurface;
  const similarPoolById = useMemo(
    () => new Map(similarPool.map((r) => [r.problem.id, r])),
    [similarPool]
  );
  const similarTarget = useMemo(() => prepareSimilarTarget(problem), [problem]);
  const similarRefinement = problem.similarRefinement;
  const similarRefinementValid =
    !!similarRefinement &&
    similarRefinement.contentHash === similarTarget.contentHash &&
    similarRefinement.shapeVersion === SIMILAR_SHAPE_VERSION;
  const similarRefinedItems = similarRefinementValid
    ? (similarRefinement?.items ?? []).filter((it) => problems.some((p) => p.id === it.problemId))
    : [];
  const similarDisplay = groupSimilarRefinedItems(similarRefinedItems);
  const showRefinedSimilar = mode === 'solution' && similarRefinementValid;

  useEffect(() => {
    setJudgeError(null);
    setShowHeld(false);
    setExpandedMetaRules(new Set());
    setExpandedSimilar(new Set());
    setJudging(false);
    setSimilarJudgeError(null);
    setShowSimilarRest(false);
    setSimilarJudging(false);
    setShowTopKeyForm(false);
  }, [problem.id]);

  const handleJudge = async () => {
    const apiKey = getStoredDecisionApiKey();
    if (!apiKey) {
      setShowTopKeyForm(true);
      return;
    }
    const candidates = recommendMetaRuleCandidates(problem, problems, 30);
    if (candidates.length === 0) {
      setJudgeError('精査できる候補が見つかりませんでした。');
      return;
    }
    setJudging(true);
    setJudgeError(null);
    try {
      const refinementInput = prepareRefinementInput(problem);
      const items = await refineMetaRuleCandidates(
        apiKey,
        refinementInput.input,
        candidates.map((c) => ({
          sourceProblemId: c.sourceProblem.id,
          ruleIndex: c.ruleIndex,
          label: c.label,
          trigger: c.trigger,
          action: c.action,
        }))
      );
      if (items.length === 0) {
        setJudgeError('候補ルールから判定できる合図を抽出できませんでした。');
        return;
      }
      onSaveDecisionRefinement?.({
        judgedAt: new Date().toISOString(),
        statementHash: refinementInput.contentHash,
        shapeVersion: RULE_SHAPE_VERSION,
        items,
      });
    } catch (e) {
      setJudgeError(e instanceof Error ? e.message : '判定に失敗しました。');
    } finally {
      setJudging(false);
    }
  };

  const handleJudgeSimilar = async () => {
    const apiKey = getStoredDecisionApiKey();
    if (!apiKey) {
      setShowTopKeyForm(true);
      return;
    }
    if (similarPool.length === 0) {
      setSimilarJudgeError('精査できる候補が見つかりませんでした。');
      return;
    }
    setSimilarJudging(true);
    setSimilarJudgeError(null);
    try {
      const items = await refineSimilarProblems(
        apiKey,
        similarTarget,
        similarPool.map((r, i) => prepareSimilarCandidate(r.problem, i + 1))
      );
      if (items.length === 0) {
        setSimilarJudgeError('判定結果を取得できませんでした。');
        return;
      }
      onSaveSimilarRefinement?.({
        judgedAt: new Date().toISOString(),
        contentHash: similarTarget.contentHash,
        shapeVersion: SIMILAR_SHAPE_VERSION,
        items,
      });
    } catch (e) {
      setSimilarJudgeError(e instanceof Error ? e.message : '判定に失敗しました。');
    } finally {
      setSimilarJudging(false);
    }
  };



  const relatedNotes = useMemo(
    () => recommendNotesForProblem(problem, notes, 5),
    [problem, notes]
  );

  /** 類題カード（ローカル表示とAI精査表示で共用。aiItem があるとAI判定バッジを足す）
   * タップで問題文の全文をその場に展開する（展開するのは問題文のみ。突破口・解法は出さない）。
   * 抜粋は約140字に丸められるため、問題文がある限り常に展開可能とする。 */
  const renderSimilarCard = (r: SimilarProblemResult, aiItem?: SimilarRefinedItem) => {
    const status = getMasteryStatus(r.problem);
    const excerpt = problemExcerpt(r.problem);
    const statement = problemStatementText(r.problem);
    const expandKey = `similar:${r.problem.id}`;
    const expanded = expandedSimilar.has(expandKey);
    const expandable = statement.trim().length > 0;
    return (
      <div
        key={r.problem.id}
        onClick={expandable ? () => toggleSimilarExpanded(expandKey) : undefined}
        className={`flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 hover:border-violet-300 transition-colors${expandable ? ' cursor-pointer' : ''}`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {aiItem && (
              <span
                className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                  isSkeletonMatch(aiItem.probability)
                    ? 'bg-emerald-100 text-emerald-800'
                    : aiItem.probability >= SIMILAR_NO_MATCH_THRESHOLD
                      ? 'bg-violet-100 text-violet-800'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                骨格 {Math.round(aiItem.probability * 100)}%
              </span>
            )}
            {aiItem && (
              <span
                className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                  isAskMatch(aiItem.askProbability)
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                問い {Math.round((aiItem.askProbability ?? 0) * 100)}%
              </span>
            )}
            {aiItem && isSkeletonMatch(aiItem.probability) && isAskMatch(aiItem.askProbability) && (
              <span className="text-[10px] font-black bg-emerald-600 text-white px-1.5 py-0.2 rounded">
                骨格・問い 一致
              </span>
            )}
            {aiItem && isSkeletonMatch(aiItem.probability) && !isAskMatch(aiItem.askProbability) && (
              <span className="text-[10px] font-black bg-emerald-600 text-white px-1.5 py-0.2 rounded">
                骨格が一致
              </span>
            )}
            {aiItem && !isSkeletonMatch(aiItem.probability) && isAskMatch(aiItem.askProbability) && (
              <span className="text-[10px] font-black bg-amber-500 text-white px-1.5 py-0.2 rounded">
                問いが一致
              </span>
            )}
            {aiItem && aiItem.localRank >= 11 && (
              <span className="text-[10px] font-bold bg-sky-100 text-sky-800 px-1.5 py-0.2 rounded">
                元は{aiItem.localRank}位
              </span>
            )}
            {aiItem && aiItem.confidence < 0.6 && (
              <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded">
                判定の自信度は低め
              </span>
            )}
            <span className="text-[10px] font-black bg-violet-100 text-violet-800 px-1.5 py-0.2 rounded">
              類似度 {scorePercent(r.score)}
            </span>
            {r.isPossibleDuplicate && (
              <span className="text-[10px] font-black bg-red-100 text-red-700 px-1.5 py-0.2 rounded flex items-center gap-1">
                <Copy className="w-3 h-3" />
                重複の可能性
              </span>
            )}
            <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded">
              {MASTERY_CONFIGS[status].symbol} {MASTERY_CONFIGS[status].label}
            </span>
            {r.problem.university && (
              <span className="text-[10px] font-bold text-slate-500">{r.problem.university}</span>
            )}
          </div>
          <p className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-1">
            {r.problem.title || '無題の問題'}
          </p>
          {expanded && expandable ? (
            <div>
              <RenderMarkdown
                text={statement}
                className="text-[11px] leading-relaxed text-slate-600 font-sans"
              />
            </div>
          ) : excerpt ? (
            <div className="line-clamp-2 overflow-hidden">
              <RenderMarkdown
                text={excerpt}
                className="text-[11px] leading-relaxed text-slate-600 font-sans"
              />
            </div>
          ) : null}
          {r.sharedTags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {parseProblemFields(r.problem.field)
                .slice(0, 4)
                .map((t, i) => (
                  <span
                    key={i}
                    className={`text-[10px] px-1.5 py-0.2 rounded font-bold ${
                      r.sharedTags.includes(t)
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-slate-50 text-slate-500'
                    }`}
                  >
                    {t}
                  </span>
                ))}
            </div>
          )}
          {r.reasons.length > 0 && (
            <p className="text-[11px] text-slate-500">{r.reasons.join(' ／ ')}</p>
          )}
          {expandable && (
            <div className="flex items-center gap-0.5 text-[11px] font-bold text-violet-700">
              {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <span>{expanded ? '閉じる' : '全文を表示'}</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectProblem(r.problem.id);
          }}
          className="shrink-0 text-[11px] font-extrabold text-violet-700 hover:text-violet-900 bg-violet-50 hover:bg-violet-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95"
        >
          <span>この問題を開く</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    );
  };

  /** AI精査で下位だった類題の折りたたみ行（タップで問題文の全文をその場に展開する。突破口・解法は出さない） */
  const renderSimilarRestRow = (item: SimilarRefinedItem) => {
    const p = similarPoolById.get(item.problemId)?.problem
      ?? problems.find((x) => x.id === item.problemId);
    if (!p) return null;
    const expandKey = `similar:${item.problemId}`;
    const expanded = expandedSimilar.has(expandKey);
    const statement = problemStatementText(p);
    return (
      <div
        key={item.problemId}
        onClick={() => toggleSimilarExpanded(expandKey)}
        className="rounded-lg bg-slate-50 border border-slate-100 cursor-pointer overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
          <span className="text-[11px] text-slate-500 line-clamp-1 min-w-0">
            {p.title || '無題の問題'}
            {item.localRank >= 11 && (
              <span className="text-sky-700 font-bold"> （元は{item.localRank}位）</span>
            )}
            {item.confidence < 0.6 && <span className="text-slate-500"> ／ 自信度は低め</span>}
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                isSkeletonMatch(item.probability)
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              骨格 {Math.round(item.probability * 100)}%
            </span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                isAskMatch(item.askProbability)
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              問い {Math.round((item.askProbability ?? 0) * 100)}%
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectProblem(item.problemId);
              }}
              className="text-[11px] font-extrabold text-violet-700 hover:text-violet-900 flex items-center gap-0.5 cursor-pointer"
            >
              <span>この問題を開く</span>
              <ExternalLink className="w-3 h-3" />
            </button>
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
            )}
          </span>
        </div>
        {expanded && (
          <div className="px-2.5 pb-2.5 pt-2 border-t border-slate-200/70">
            <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
              <span
                className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                  isSkeletonMatch(item.probability)
                    ? 'bg-emerald-100 text-emerald-800'
                    : item.probability >= SIMILAR_NO_MATCH_THRESHOLD
                      ? 'bg-violet-100 text-violet-800'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                骨格 {Math.round(item.probability * 100)}%
              </span>
              <span
                className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                  isAskMatch(item.askProbability)
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                問い {Math.round((item.askProbability ?? 0) * 100)}%
              </span>
              {isSkeletonMatch(item.probability) && isAskMatch(item.askProbability) && (
                <span className="text-[10px] font-black bg-emerald-600 text-white px-1.5 py-0.2 rounded">
                  骨格・問い 一致
                </span>
              )}
              {isSkeletonMatch(item.probability) && !isAskMatch(item.askProbability) && (
                <span className="text-[10px] font-black bg-emerald-600 text-white px-1.5 py-0.2 rounded">
                  骨格が一致
                </span>
              )}
              {!isSkeletonMatch(item.probability) && isAskMatch(item.askProbability) && (
                <span className="text-[10px] font-black bg-amber-500 text-white px-1.5 py-0.2 rounded">
                  問いが一致
                </span>
              )}
              {item.localRank >= 11 && (
                <span className="text-[10px] font-bold bg-sky-100 text-sky-800 px-1.5 py-0.2 rounded">
                  元は{item.localRank}位
                </span>
              )}
              {item.confidence < 0.6 && (
                <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded">
                  判定の自信度は低め
                </span>
              )}
              {p.university && (
                <span className="text-[10px] font-bold text-slate-500">{p.university}</span>
              )}
            </div>
            {statement ? (
              <div>
                <RenderMarkdown
                  text={statement}
                  className="text-[11px] leading-relaxed text-slate-600 font-sans"
                />
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">問題文が登録されていません。</p>
            )}
            {parseProblemFields(p.field).length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {parseProblemFields(p.field)
                  .slice(0, 4)
                  .map((t, i) => (
                    <span
                      key={i}
                      className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-slate-100 text-slate-500"
                    >
                      {t}
                    </span>
                  ))}
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectProblem(item.problemId);
                }}
                className="shrink-0 text-[11px] font-extrabold text-violet-700 hover:text-violet-900 bg-white hover:bg-violet-100 border border-violet-200 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95"
              >
                <span>この問題を開く</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      id="problem-recommendations"
      className="bg-white border border-violet-200/90 rounded-2xl shadow-2xs overflow-hidden no-print"
    >
      <button
        type="button"
        data-testid="recommendations-toggle"
        aria-expanded={isOpen}
        onClick={toggleOpen}
        className="w-full px-4 sm:px-5 py-3 bg-violet-50/60 hover:bg-violet-50 flex items-center justify-between transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-violet-600 text-white flex items-center justify-center shadow-2xs">
            <Sparkles className="w-4 h-4" />
          </span>
          <span className="text-left">
            <span className="block text-xs sm:text-sm font-extrabold text-slate-900">
              類題・メタ解法・経験則ノートのおすすめ
              <span className="ml-2 text-[11px] font-bold text-violet-700">類題 {similar.length}件</span>
            </span>
          </span>
        </span>
        {isOpen ? (
          <ChevronDown className="w-4 h-4 text-slate-500" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-500" />
        )}
      </button>

      {isOpen && (
        <div className="p-4 sm:p-5 space-y-6">
          {/* AI精査（Gemini Decision・オンデマンド）共通アクション行: 精査の入口はここに集約 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleJudge}
                disabled={judging}
                className="text-[11px] font-extrabold text-white bg-violet-600 hover:bg-violet-700 px-3 py-2 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-60 shadow-2xs"
              >
                {judging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{judging ? 'AI判定中…' : 'メタ解法をAIで精査'}</span>
              </button>
              {refinementValid && (
                <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded">
                  メタ解法 精査済み
                </span>
              )}
              <button
                type="button"
                onClick={handleJudgeSimilar}
                disabled={similarJudging}
                className="text-[11px] font-extrabold text-white bg-violet-600 hover:bg-violet-700 px-3 py-2 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-60 shadow-2xs"
              >
                {similarJudging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{similarJudging ? 'AI判定中…' : '類題をAIで精査'}</span>
              </button>
              {similarRefinementValid && (
                <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded">
                  類題 精査済み
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowTopKeyForm(!showTopKeyForm)}
                className="text-[10.5px] font-bold text-slate-500 hover:text-slate-600 flex items-center gap-1 cursor-pointer"
              >
                <KeyRound className="w-3 h-3" />
                <span>APIキー設定</span>
              </button>
            </div>
            {!apiKeySet && !showTopKeyForm && (
              <p className="text-[10.5px] text-slate-500">
                AI精査にはGemini APIキー（無料枠）が必要です。管理画面の「APIキー」欄で設定してください（キーはこの端末にだけ保存され、同期されません）。
              </p>
            )}
            {judgeError && (
              <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-800 font-bold flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                <span className="flex-1 break-words">メタ解法のAI精査: {judgeError}</span>
              </div>
            )}
            {similarJudgeError && (
              <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-800 font-bold flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                <span className="flex-1 break-words">類題のAI精査: {similarJudgeError}</span>
              </div>
            )}
            {showTopKeyForm && (
              <DecisionKeySetupBox onClose={() => setShowTopKeyForm(false)} />
            )}
          </div>

          {/* 類題検索 */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h5 className="text-xs sm:text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Search className="w-4 h-4 text-violet-600" />
                  類題
                  <span className="text-[10px] bg-violet-100 text-violet-800 font-bold px-1.5 py-0.2 rounded">
                    {showRefinedSimilar ? `AI精査 ${similarRefinedItems.length}件` : `上位${similar.length}件`}
                  </span>
                  {showRefinedSimilar && (
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded">
                      AI精査済み
                    </span>
                  )}
                </h5>
              </div>
              <div className="inline-flex rounded-lg p-0.5 bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setMode('surface')}
                  className={`px-3 py-1.5 text-xs rounded-md font-bold transition-all cursor-pointer ${
                    mode === 'surface' ? 'bg-white shadow-2xs text-violet-800' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  見た目（問題文）
                </button>
                <button
                  type="button"
                  onClick={() => setMode('solution')}
                  className={`px-3 py-1.5 text-xs rounded-md font-bold transition-all cursor-pointer ${
                    mode === 'solution' ? 'bg-white shadow-2xs text-violet-800' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  解法（突破口）
                </button>
              </div>
            </div>

            {showRefinedSimilar ? (
              <div className="space-y-2">
                {similarDisplay.noMatch && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 font-bold flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      AI判定では、候補の中に解法の骨格が一致する類題は見つかりませんでした（骨格の最も高い判定でも
                      {Math.round(similarDisplay.topProbability * 100)}%、問いの最も高い判定でも
                      {Math.round(similarDisplay.topAskProbability * 100)}%）。以下の並び替えは参考表示です。
                    </span>
                  </div>
                )}
                {similarDisplay.askOnlyMatch && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800 font-bold flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span>
                      AI判定では、解法の骨格が一致する類題は見つかりませんでしたが、問われ方が一致する問題はあります（「問いが一致」バッジ）。以下の並び替えは参考表示です。
                    </span>
                  </div>
                )}
                {similarDisplay.main.map((it) => {
                  const r = similarPoolById.get(it.problemId);
                  return r ? renderSimilarCard(r, it) : null;
                })}
                {similarDisplay.rest.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowSimilarRest(!showSimilarRest)}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
                    >
                      {showSimilarRest ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      <span>その他（AI判定では下位）（{similarDisplay.rest.length}件）</span>
                    </button>
                    {showSimilarRest && (
                      <div className="mt-1.5 space-y-1">
                        {similarDisplay.rest.map((it) => renderSimilarRestRow(it))}
                      </div>
                    )}
                  </div>
                )}
                <p className="text-[10.5px] text-slate-500">
                  {similarRefinement?.judgedAt
                    ? `精査日時: ${new Date(similarRefinement.judgedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ／ `
                    : ''}
                  AI判定は問題文と突破口だけから、解法の骨格と「何を問われているか」の2軸で計算しています。最終判断は自分で。
                </p>
              </div>
            ) : (
              <>
                {similar.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    {mode === 'surface'
                      ? '問題文が似ている問題は見つかりませんでした。'
                      : '突破口・解法が登録されている問題の中に、似ているものは見つかりませんでした。'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {similar.map((r) => renderSimilarCard(r))}
                  </div>
                )}

                {mode === 'solution' && similarRefinement && !similarRefinementValid && (
                  <p className="text-[11px] text-slate-500 mt-3">
                    問題文・突破口が変更されたため、前回のAI精査結果は無効になっています。再精査は上部の「類題をAIで精査」から。
                  </p>
                )}
              </>
            )}
          </section>

          {/* メタ解法おすすめ */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h5 className="text-xs sm:text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-amber-500" />
                この問題に効きそうなメタ解法
                <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded">
                  {refinementValid ? `AI精査 ${refinedItems.length}件` : `${metaRules.length}件`}
                </span>
                {refinementValid && (
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded">
                    AI精査済み
                  </span>
                )}
              </h5>
            </div>

            {refinementValid ? (
              <div className="space-y-2">
                {refinedMain.length === 0 && (
                  <p className="text-xs text-slate-500 py-1">
                    AI判定で確率50%以上のメタ解法はありませんでした。下の「判断保留・低確率」を確認してください。
                  </p>
                )}
                {refinedMain.map((it) => {
                  const source = problems.find((p) => p.id === it.sourceProblemId);
                  const expandKey = `${it.sourceProblemId}:${it.ruleIndex ?? 0}`;
                  const expanded = expandedMetaRules.has(expandKey);
                  const fullText = expanded ? refinedRuleFullText(it) : null;
                  return (
                    <div
                      key={expandKey}
                      onClick={() => toggleMetaRuleExpanded(expandKey)}
                      className="p-3 rounded-xl border border-amber-200/80 bg-amber-50/40 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.2 rounded ${
                            it.probability >= 0.8
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          AI判定 {Math.round(it.probability * 100)}%
                        </span>
                        {it.label && (
                          <span className="text-[10px] font-bold bg-white text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded">
                            {it.label}
                          </span>
                        )}
                        {it.confidence < 0.6 && (
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded">
                            判定の自信度は低め
                          </span>
                        )}
                      </div>
                      {expanded && fullText ? (
                        <div>
                          <RenderMarkdown
                            text={fullText}
                            className="text-xs sm:text-[13px] leading-relaxed text-slate-800 font-sans"
                          />
                        </div>
                      ) : (
                        <>
                          <div className={expanded ? '' : 'line-clamp-2 overflow-hidden'}>
                            <RenderMarkdown
                              text={it.trigger}
                              className="text-xs sm:text-[13px] leading-relaxed font-bold text-slate-900 font-sans"
                            />
                          </div>
                          {it.action && (
                            <div className={expanded ? 'mt-0.5' : 'line-clamp-2 overflow-hidden mt-0.5'}>
                              <RenderMarkdown
                                text={it.action}
                                className="text-[11px] leading-relaxed text-slate-600 font-sans"
                              />
                            </div>
                          )}
                        </>
                      )}
                      <div className="mt-1.5 flex items-center gap-0.5 text-[11px] font-bold text-amber-700">
                        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        <span>{expanded ? '閉じる' : '全文を表示'}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-slate-500">
                          出典: {source?.title || '無題の問題'}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProblem(it.sourceProblemId);
                          }}
                          className="shrink-0 text-[11px] font-extrabold text-amber-800 hover:text-amber-950 bg-white hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                        >
                          <span>出典問題を開く</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {refinedHeld.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowHeld(!showHeld)}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
                    >
                      {showHeld ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      <span>判断保留・低確率（{refinedHeld.length}件）</span>
                    </button>
                    {showHeld && (
                      <div className="mt-1.5 space-y-1">
                        {refinedHeld.map((it) => {
                          const source = problems.find((p) => p.id === it.sourceProblemId);
                          const expandKey = `${it.sourceProblemId}:${it.ruleIndex ?? 0}`;
                          const expanded = expandedMetaRules.has(expandKey);
                          const fullText = expanded ? refinedRuleFullText(it) : null;
                          return (
                            <div
                              key={expandKey}
                              onClick={() => toggleMetaRuleExpanded(expandKey)}
                              className="rounded-lg bg-slate-50 border border-slate-100 cursor-pointer overflow-hidden"
                            >
                              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                                <span className="text-[11px] text-slate-500 line-clamp-1 min-w-0">
                                  {it.label ? `${it.label}: ` : ''}
                                  {it.trigger}
                                  <span className="text-slate-500"> ／ {source?.title || '無題の問題'}</span>
                                </span>
                                <span className="flex items-center gap-1 shrink-0">
                                  <span className="text-[10px] font-black bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded">
                                    {Math.round(it.probability * 100)}%
                                  </span>
                                  {expanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                                  )}
                                </span>
                              </div>
                              {expanded && (
                                <div className="px-2.5 pb-2.5 pt-2 border-t border-slate-200/70">
                                  <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                                    <span className="text-[10px] font-black bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded">
                                      AI判定 {Math.round(it.probability * 100)}%
                                    </span>
                                    {it.label && (
                                      <span className="text-[10px] font-bold bg-white text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded">
                                        {it.label}
                                      </span>
                                    )}
                                    {it.confidence < 0.6 && (
                                      <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.2 rounded">
                                        判定の自信度は低め
                                      </span>
                                    )}
                                  </div>
                                  {fullText ? (
                                    <div>
                                      <RenderMarkdown
                                        text={fullText}
                                        className="text-xs leading-relaxed text-slate-700 font-sans"
                                      />
                                    </div>
                                  ) : (
                                    <>
                                      <div>
                                        <RenderMarkdown
                                          text={it.trigger}
                                          className="text-xs leading-relaxed font-bold text-slate-800 font-sans"
                                        />
                                      </div>
                                      {it.action && (
                                        <div className="mt-0.5">
                                          <RenderMarkdown
                                            text={it.action}
                                            className="text-[11px] leading-relaxed text-slate-600 font-sans"
                                          />
                                        </div>
                                      )}
                                    </>
                                  )}
                                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-[11px] text-slate-500">
                                      出典: {source?.title || '無題の問題'}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onSelectProblem(it.sourceProblemId);
                                      }}
                                      className="shrink-0 text-[11px] font-extrabold text-amber-800 hover:text-amber-950 bg-white hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                                    >
                                      <span>出典問題を開く</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[10.5px] text-slate-500">
                  {refinement?.judgedAt
                    ? `精査日時: ${new Date(refinement.judgedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ／ `
                    : ''}
                  AI判定は問題文とルールの合図だけから計算しています。最終判断は自分で。
                </p>
              </div>
            ) : (
              <>
                {refinement && !refinementValid && (
                  <p className="text-[11px] text-slate-500 mb-2">
                    問題文が変更されたため、前回のAI精査結果は無効になっています。再精査は上部の「メタ解法をAIで精査」から。
                  </p>
                )}


                {metaRules.length === 0 ? (
                  <p className="text-xs text-slate-500 py-1">
                    同分野タグやトリガー表現が一致するメタ解法は見つかりませんでした。
                  </p>
                ) : (
                  <div className="space-y-2">
                    {metaRules.map((r) => {
                      const expandKey = `${r.sourceProblem.id}:${r.ruleIndex}`;
                      const expanded = expandedMetaRules.has(expandKey);
                      const collapsedText = truncateMarkdownSafe(r.ruleText, 220);
                      const expandable =
                        collapsedText !== r.ruleText ||
                        r.ruleText.split('\n').filter((l) => l.trim()).length > 3;
                      return (
                        <div
                          key={expandKey}
                          onClick={expandable ? () => toggleMetaRuleExpanded(expandKey) : undefined}
                          className={`p-3 rounded-xl border border-amber-200/80 bg-amber-50/40${expandable ? ' cursor-pointer' : ''}`}
                        >
                          {expanded ? (
                            <div>
                              <RenderMarkdown
                                text={r.ruleText}
                                className="text-xs sm:text-[13px] leading-relaxed text-slate-800 font-sans"
                              />
                            </div>
                          ) : (
                            <div className="line-clamp-3 overflow-hidden">
                              <RenderMarkdown
                                text={collapsedText}
                                className="text-xs sm:text-[13px] leading-relaxed text-slate-800 font-sans"
                              />
                            </div>
                          )}
                          {expandable && (
                            <div className="mt-1.5 flex items-center gap-0.5 text-[11px] font-bold text-amber-700">
                              {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                              <span>{expanded ? '閉じる' : '全文を表示'}</span>
                            </div>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11px] text-slate-500">
                              出典: {r.sourceProblem.title || '無題の問題'}{r.label ? `（${r.label}）` : ''} ／ {r.reasons.join(' ／ ')}
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectProblem(r.sourceProblem.id);
                              }}
                              className="shrink-0 text-[11px] font-extrabold text-amber-800 hover:text-amber-950 bg-white hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                            >
                              <span>出典問題を開く</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>

          {/* 関係する経験則ノート */}
          <section>
            <h5 className="text-xs sm:text-sm font-extrabold text-slate-800 flex items-center gap-1.5 mb-2.5">
              <Notebook className="w-4 h-4 text-indigo-600" />
              関係する経験則ノート
              <span className="text-[10px] bg-indigo-100 text-indigo-800 font-bold px-1.5 py-0.2 rounded">
                {relatedNotes.length}件
              </span>
            </h5>
            {relatedNotes.length === 0 ? (
              <p className="text-xs text-slate-500 py-1">
                分野やキーワードが一致する経験則ノートは見つかりませんでした。
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {relatedNotes.map((r) => (
                  <button
                    key={r.note.id}
                    type="button"
                    onClick={() => onOpenNote(r.note.id)}
                    title={r.reasons.join(' ／ ')}
                    className="px-3 py-2 bg-indigo-50/60 hover:bg-indigo-100/70 border border-indigo-200 rounded-xl text-left transition-all cursor-pointer active:scale-95 max-w-full"
                  >
                    <span className="block text-xs font-bold text-slate-900 line-clamp-1">{r.note.title}</span>
                    <span className="block text-[10px] text-slate-500 line-clamp-1">
                      {r.isManuallyLinked ? '紐付け済み' : `一致度 ${scorePercent(r.score)}`}
                      {r.reasons.filter((x) => x !== '手動で紐付け済み').length > 0
                        ? ` ／ ${r.reasons.filter((x) => x !== '手動で紐付け済み').join(' ／ ')}`
                        : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
});

export default ProblemRecommendations;
