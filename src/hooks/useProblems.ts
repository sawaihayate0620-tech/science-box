/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { MathProblem, ChatMessage, FilePayload, CrossProblemNote, ProblemFolder, MasteryStatus, ReviewState, DecisionRefinement, SimilarRefinement } from '../types';
import { persistProblemsMaster, loadProblemsMaster } from '../lib/storage';
import { notifySaveFailure, clearSaveFailure } from '../lib/saveNotice';
import { stampProblemMarks, PROBLEM_MARK_FIELDS } from '../lib/problemMarks';

/**
 * 問題データを保存し、失敗したら画面通知（再試行つき）につなぐ（A1）。
 * これまでは .catch(console.error) で握り潰され、戻り値 false も無視されて
 * いたため、保存失敗にユーザーが気づけなかった。
 */
function persistProblemsWithNotice(probs: MathProblem[], immediate = false): void {
  persistProblemsMaster(probs, immediate).then(
    (ok) => {
      if (ok) {
        clearSaveFailure('問題データの保存');
      } else {
        console.error('Persist to IndexedDB reported failure');
        notifySaveFailure('問題データの保存', () => persistProblemsMaster(probs, true));
      }
    },
    (err) => {
      console.error('Persist to IndexedDB failed:', err);
      notifySaveFailure('問題データの保存', () => persistProblemsMaster(probs, true));
    }
  );
}
import { getStoredSources, saveStoredSources } from '../lib/sourceStorage';
import { 
  extractEffectiveProblemText, 
  extractEffectiveBreakthroughPoint,
  extractEffectiveStrategyAndBreakthrough,
  extractEffectiveMetaSolutionRule,
  clearProblemUtilsCache
} from '../lib/problemUtils';
import { normalizeProblemFolderIds } from '../lib/folderUtils';
import { formatAsMarkdownQuote, copyToClipboard, repairBrokenQuoteText } from '../lib/selectionQuoteUtils';
import { downloadSingleProblemMarkdown } from '../lib/geminiExportUtils';
import { getMasteryStatus, getNextMasteryStatus } from '../lib/masteryUtils';
import { recordLocalDeletedProblemId, recordLocalDeletedChatMessage, recordLocalDeletedChatMessages } from '../lib/deletedIds';
import { dedupeProblemsById } from '../lib/githubGistSync';
import { resolveActiveProblemIdOnOverwrite } from '../lib/activeProblemOnOverwrite';
import { diagStart, diagEnd } from '../lib/diagnostics';

// Initial placeholder lesson for perfect "Derangement" complete permutation problem
export const INITIAL_PROBLEMS: MathProblem[] = [
  {
    id: 'derangement_problem_root',
    title: '完全順列（攪乱順列）の一般項と極限',
    university: '北海道大学 理系二次試験',
    field: '確率',
    folderId: 'folder_hokudai',
    folderIds: ['folder_hokudai'],
    problemText: 'nを3以上の整数とする。1からnまでの番号がついたn個の箱がある。それぞれの箱に、1からnまでの番号がついたn枚のカードを1枚ずつ入れる時、どの箱の番号とも、中に入れたカードの番号が一致しないような入れ方は何通りあるか求めよ。また、nが極限まで大きくなるときの一致しない確率の極限値を求めよ。',
    problemFile: null,
    createdAt: '2026-06-04T10:30:00Z',
    isWeak: true,
    masteryStatus: 'failed',
    breakthroughPoint: '「少なくとも1つが一致する」事象の数え上げ。全体 $n!$ 通りから、重複なく数え上げるための「包除原理（Inclusion-Exclusion Principle）」の適用、または漸化式 $D_n = (n-1)(D_{n-1} + D_{n-2})$ の作成。',
    strategyAndBreakthrough: '【本番戦略】難易度B・目標時間25分・完答必須。「どの箱とも一致しない」という否定命題をダイレクトに数えるのではなく、「少なくとも1つの箱で番号が一致する」余事象に着目し、ベン図の重なりを調整する「包除原理」を展開すること。または、1番のカードが入った箱をk番として漸化式 D_n = (n-1)(D_{n-1} + D_{n-2}) を導出する。',
    metaSolutionRule: '・「少なくとも1つが満たす」条件が複数絡む場合は、迷わず包除原理（または余事象）を使え\n・カードと箱の一致問題では、1番目の行き先で場合分けして漸化式を立てるのが王道の思考パターン\n・極限値が 1/e に収束する背景には、指数関数 e^x のテイラー級数が潜んでいる',
    analysisResult: `### 📚 1. 問題の再掲
1からnまでの番号がついたn個の箱がある。それぞれの箱に、1からnまでの番号がついたn枚のカードを1枚ずつ入れるとき、どの箱の番号とも、中に入れたカードの番号が一致しないような入れ方は何通りあるか求めよ。また、nが極限まで大きくなるときの一致しない確率の極限値を求めよ。

### 💡 2. 【ここさえ分かれば解けた！突破口ポイント】
・「どの箱とも一致しない」という否定命題をダイレクトに数えるのではなく、「少なくとも1つの箱で番号が一致する」余事象に着目し、ベン図の重なりを調整する**「包除原理」**を展開すること。
・または、1番のカードが入った箱を $k$ 番として、残りの配置を「$k$番のカードが1番に入るか否か」で場合分けして**漸化式 $D_n = (n-1)(D_{n-1} + D_{n-2})$** を導出すること。

### 🗣️ 3. 独り言つき徹底解説 (この問題に出会った時、賢い人はどう考えるか？)
「さて、これは数学A・確率で極めて有名な『完全順列（攪乱順列）』の問題だな。数式ばかりを追うと本質を見失う。まずは $n=3$, $n=4$ あたりで具体的に実験して感覚を掴むのが必勝パターンだ。
もし箱が3個 $(1, 2, 3)$ でカードが $3$ 枚あるとする。
一致しないパターンは、$(2, 3, 1)$ または $(3, 1, 2)$ の 2通り しかない。
確率は $2 / 3! = 1/3 \\approx 0.333$ だな。

では $n$ 個に拡張した時、ダイレクトに数え上げるのは不可能なほど枝分かれが多い。どうする？
『〇個の条件が同時に破られる』タイプの問題は、**包除原理**で解くのが最も自然だ。
事象 $A_k$ を『$k$ 番目の箱に $k$ のカードが入る事象』とおけば、求めたいのは $\\left| \\bigcap_{k=1}^n \\overline{A_k} \\right|$ だ。
ベン図の和集合の公式：
$|A_1 \\cup A_2 \\cup \\cdots \\cup A_n| = \\sum |A_i| - \\sum |A_i \\cap A_j| + \\sum |A_i \\cap A_j \\cap A_k| - \\cdots$
を適用すれば、階乗の計算が綺麗に約分されて交代級数が出現するはずだ！」

### 🔄 4. 【別解の徹底解説】
**【アプローチB：漸化式によるアプローチ】**
$n$ 個の完全順列の総数を $D_n$ とする。
1番の箱にカード $k$ ($k \\neq 1$, $n-1$ 通り) が入るとする。
次に $k$ 番の箱に着目する：
1. **$k$ 番の箱にカード 1 が入る場合**：残りの $n-2$ 個の箱とカードで完全順列を作るので $D_{n-2}$ 通り。
2. **$k$ 番の箱にカード 1 以外が入る場合**：カード 1 を一時的に『カード $k$』とみなせば、残り $n-1$ 個の箱とカードで完全順列を作るのと同値なので $D_{n-1}$ 通り。
したがって、漸化式 $D_n = (n-1)(D_{n-1} + D_{n-2})$ が成立する。

### 📝 5. 模範解答プロセス
$k$ 番目の箱にカード $k$ が入る事象を $A_k$ ($k=1, 2, \\dots, n$) とする。
求める事象は $\\bigcap_{k=1}^n \\overline{A_k}$ であり、全事象の数は $n!$ である。
ド・モルガンの法則および包除原理より、
$$ |\\bigcup_{k=1}^n A_k| = \\sum_{k=1}^n |A_k| - \\sum_{1 \\le i < j \\le n} |A_i \\cap A_j| + \\cdots + (-1)^{n-1} |A_1 \\cap \\cdots \\cap A_n| $$
ここで、$m$ 個の特定の箱に一致するカードが入る並べ方は $(n-m)!$ 通りであり、箱の選び方は $\\binom{n}{m}$ 通りあるので、
$$ \\sum |A_{i_1} \\cap \\cdots \\cap A_{i_m}| = \\binom{n}{m} (n-m)! = \\frac{n!}{m!} $$
したがって、
$$ |\\bigcup_{k=1}^n A_k| = n! \\left( \\frac{1}{1!} - \\frac{1}{2!} + \\frac{1}{3!} - \\cdots + \\frac{(-1)^{n-1}}{n!} \\right) $$
よって、どの箱とも一致しない並べ方の総数 $D_n$ は、
$$ D_n = n! - |\\bigcup_{k=1}^n A_k| = n! \\sum_{k=0}^n \\frac{(-1)^k}{k!} $$
また、その確率 $P_n$ は、
$$ P_n = \\frac{D_n}{n!} = \\sum_{k=0}^n \\frac{(-1)^k}{k!} = 1 - 1 + \\frac{1}{2!} - \\frac{1}{3!} + \\cdots + \\frac{(-1)^n}{n!} $$
マクローリン展開 $e^x = \\sum_{k=0}^\\infty \\frac{x^k}{k!}$ において $x = -1$ とすることにより、
$$ \\lim_{n \\to \\infty} P_n = \\frac{1}{e} \\approx 0.367879 $$

### 💎 6. 【この問題から学べる「他でも使える大原則・テクニック」】
・**「少なくとも1つが満たす」条件が複数絡む場合は、迷わず包除原理（または余事象）を使え**
・**カードと箱の一致問題では、1番目の行き先で場合分けして漸化式 $D_n = (n-1)(D_{n-1} + D_{n-2})$ を立てるのが王道の思考パターン**
・**極限値がネイピア数の逆数 $1/e$ に収束する背景には、指数関数 $e^x$ のテイラー級数が潜んでいる**`,
    chatHistory: [
      {
        id: 'chat_init',
        role: 'model',
        text: '思考回路のインストール完了です！難所とされるこちらの解法について、「この記述の根拠がもっと知りたい」「別解はどう展開するか」など、お気軽に入力してくださいね。合格へ並走します！',
        timestamp: '10:30:05',
      },
    ],
    insightMemo:
      '完全順列の極限が 1/e になる背景はマクローリン展開。北大や京大の頻出テーマなので、包除原理と漸化式の双方から導出できるように記述を定着させる。',
  },
];

interface UseProblemsOptions {
  tags: string[];
  onUpdateTags: (tags: string[]) => void;
  sources: string[];
  onUpdateSources: (sources: string[]) => void;
  onScrollToProblem?: () => void;
  onImportMergeFolders?: (folders: ProblemFolder[]) => void;
  onImportOverwriteFolders?: (folders: ProblemFolder[]) => void;
  onResetFolders?: () => void;
  onImportMergeCrossNotes?: (notes: CrossProblemNote[]) => void;
  onImportOverwriteCrossNotes?: (notes: CrossProblemNote[]) => void;
  onResetCrossNotes?: () => void;
  onProblemsSaved?: (problems: MathProblem[]) => void;
}

export function useProblems({
  tags,
  onUpdateTags,
  sources,
  onUpdateSources,
  onScrollToProblem,
  onImportMergeFolders,
  onImportOverwriteFolders,
  onResetFolders,
  onImportMergeCrossNotes,
  onImportOverwriteCrossNotes,
  onResetCrossNotes,
  onProblemsSaved,
}: UseProblemsOptions) {
  const [problems, setProblems] = useState<MathProblem[]>([]);
  const problemsRef = useRef<MathProblem[]>(problems);

  // Synchronize problemsRef when state updates commit, without clobbering pending synchronous modifications
  useEffect(() => {
    problemsRef.current = problems;
  }, [problems]);

  const [activeProblemId, setActiveProblemId] = useState<string | null>(null);
  const activeProblemIdRef = useRef<string | null>(activeProblemId);
  activeProblemIdRef.current = activeProblemId;

  const [apiError, setApiError] = useState<string | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  // Copy active problem text state
  const [copiedProblemText, setCopiedProblemText] = useState(false);
  const copyProblemTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Gemini markdown download toast state
  const [downloadedGeminiFilename, setDownloadedGeminiFilename] = useState<string | null>(null);
  const geminiDownloadTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Insight memo temporary input states
  const [tempInsightMemo, setTempInsightMemo] = useState('');
  const [tempInsightMemoFile, setTempInsightMemoFile] = useState<FilePayload | null>(null);

  // Selected doubt quotes for External AI Question flow（複数ためられる）
  const [selectedQuestionQuotes, setSelectedQuestionQuotes] = useState<string[]>([]);

  // Track last saved problems to avoid redundant disk writes and infinite/double saves
  const lastPersistedRef = useRef<MathProblem[] | null>(null);

  // Sync from IndexedDB (Single Source of Truth) on mount
  useEffect(() => {
    let isCancelled = false;

    async function initStorage() {
      try {
        const { problems: loaded, isFirstTimeUser } = await loadProblemsMaster();
        if (isCancelled) return;

        if (loaded && loaded.length > 0) {
          const sanitized = loaded
            .map((prob: any) => {
              if (!prob) return null;
              const hasChatHistory = Array.isArray(prob.chatHistory);
              const chatHist = hasChatHistory ? prob.chatHistory : [];

              const safeChatHistory = chatHist
                .filter((chat: any) => chat !== null && chat !== undefined)
                .map((chat: any) => ({
                  id: chat.id || 'chat_' + Math.random().toString(36).substr(2, 5),
                  role: (chat.role === 'user' ? 'user' : 'model') as 'user' | 'model',
                  text: typeof chat.text === 'string' ? chat.text : String(chat.text || ''),
                  timestamp: chat.timestamp || new Date().toLocaleTimeString(),
                  attachedFile: null,
                  aiModelName: chat.aiModelName || undefined,
                  questionType: chat.questionType || undefined,
                }));

              const directProblemText = typeof prob.problemText === 'string' ? prob.problemText.trim() : '';
              // Prioritize original problemText if present, fall back to extracted text.
              // v246: 抽出は必要な時だけ（既にある問題では解説全文の走査をしない）。
              const resolvedProblemText = directProblemText || extractEffectiveProblemText(prob);
              const effectiveBrk = prob.breakthroughPoint ? '' : extractEffectiveBreakthroughPoint(prob);
              const normalizedFolders = normalizeProblemFolderIds(prob.folderIds, prob.folderId);

              return {
                id: prob.id || 'math_' + Date.now() + Math.random().toString(36).substr(2, 5),
                title: typeof prob.title === 'string' ? prob.title : '無題の問題',
                university: typeof prob.university === 'string' ? prob.university : '出典不明',
                field: typeof prob.field === 'string' ? prob.field : 'その他',
                folderId: normalizedFolders.folderId,
                folderIds: normalizedFolders.folderIds,
                problemText: resolvedProblemText,
                problemFile: null,
                createdAt: typeof prob.createdAt === 'string' ? prob.createdAt : new Date().toISOString(),
                isWeak: !!prob.isWeak,
                isFavorite: Boolean(prob.isFavorite),
                masteryStatus: prob.masteryStatus || (prob.isWeak ? 'failed' : 'unattempted'),
                reviewState: prob.reviewState || undefined,
                reviewExcluded: prob.reviewExcluded ? true : undefined,
                decisionRefinement: prob.decisionRefinement || undefined,
                similarRefinement: prob.similarRefinement || undefined,
                chatHistory: safeChatHistory,
                analysisResult: prob.analysisResult || undefined,
                breakthroughPoint: prob.breakthroughPoint || effectiveBrk || undefined,
                strategyAndBreakthrough: (typeof prob.strategyAndBreakthrough === 'string' && prob.strategyAndBreakthrough.trim().length > 0)
                  ? prob.strategyAndBreakthrough.trim()
                  : extractEffectiveStrategyAndBreakthrough(prob) || undefined,
                metaSolutionRule: (typeof prob.metaSolutionRule === 'string' && prob.metaSolutionRule.trim().length > 0)
                  ? prob.metaSolutionRule.trim()
                  : extractEffectiveMetaSolutionRule(prob) || undefined,
                insightMemo: prob.insightMemo ? repairBrokenQuoteText(prob.insightMemo) : undefined,
                insightMemoFile: null,
                updatedAt: typeof prob.updatedAt === 'string' ? prob.updatedAt : undefined,
                memoUpdatedAt: typeof prob.memoUpdatedAt === 'string'
                  ? prob.memoUpdatedAt
                  : (prob.insightMemo && prob.insightMemo.trim().length > 0 ? (prob.updatedAt || prob.createdAt) : undefined),
                marksUpdatedAt:
                  prob.marksUpdatedAt && typeof prob.marksUpdatedAt === 'object'
                    ? prob.marksUpdatedAt
                    : undefined,
              };
            })
            .filter(Boolean) as MathProblem[];

          // If the list ONLY contains the legacy placeholder sample, remove it so user starts fresh
          const placeholderOnly = sanitized.length === 1 && sanitized[0].id === 'derangement_problem_root';
          // 端末内に同じIDの問題が重複して残っていたら、最初の1件だけに
          // 掃除する（2026-11-22 の+100件重複事故の後始末）。掃除したら
          // 保存し直して、次回の同期で重複がクラウドへ戻らないようにする。
          const finalProblems = placeholderOnly ? [] : dedupeProblemsById(sanitized);

          lastPersistedRef.current = finalProblems;
          problemsRef.current = finalProblems;
          setProblems(finalProblems);
          if (finalProblems.length === 0 && sanitized.length > 0) {
            persistProblemsWithNotice([]);
          } else if (finalProblems.length !== sanitized.length && !placeholderOnly) {
            persistProblemsWithNotice(finalProblems);
          }

          // Synchronize and prioritize sources from currently registered problems
          const registeredProblemSources = getStoredSources(finalProblems);
          const mergedSources = Array.from(new Set([...registeredProblemSources, ...sources]));
          saveStoredSources(mergedSources);
          onUpdateSources(mergedSources);
        } else if (isFirstTimeUser) {
          // First-time user starts clean with 0 problems unless cloud sync already provided items
          if (problemsRef.current.length === 0) {
            lastPersistedRef.current = [];
            problemsRef.current = [];
            setProblems([]);
            persistProblemsWithNotice([]);
          }
        } else {
          // Existing user with empty problem set unless cloud sync already provided items
          if (problemsRef.current.length === 0) {
            lastPersistedRef.current = [];
            problemsRef.current = [];
            setProblems([]);
          }
        }
      } catch (e) {
        console.error('Storage initialization error:', e);
        // CRITICAL: NEVER overwrite user data with INITIAL_PROBLEMS on read error!
        setApiError(
          'データの読み込み中に問題が発生しました。データ保護のため初期化は行われませんでした。ページを再読み込みしてください。'
        );
      } finally {
        if (!isCancelled) {
          setIsInitialized(true);
        }
      }
    }

    initStorage();

    return () => {
      isCancelled = true;
    };
  }, []);

  // Fail-safe auto-save in case problems was mutated outside saveProblems (only after initialized)
  useEffect(() => {
    if (!isInitialized) return;
    if (lastPersistedRef.current === problems) return;
    lastPersistedRef.current = problems;
    persistProblemsWithNotice(problems);
  }, [problems, isInitialized]);

  // Master problem saver with IndexedDB persistence and source sync
  const saveProblems = useCallback((rawNewProbs: MathProblem[], options?: { skipAutoSync?: boolean }) => {
    // 保存の入口でもID重複を落とす。取り込みやマージの経路で同じ問題が
    // 2件混ざっても、ここを通れば端末内にも同期にも残らない。
    const newProbs = dedupeProblemsById(rawNewProbs);
    const diagId = diagStart('save_problems', { count: newProbs.length });
    problemsRef.current = newProbs;
    lastPersistedRef.current = newProbs;
    setProblems(newProbs);
    // Instant safe queue save to IndexedDB (single source of truth)
    persistProblemsWithNotice(newProbs);

    // Automatically sync any newly added problem sources ONLY if new sources are actually present
    const extracted = getStoredSources(newProbs);
    const merged = Array.from(new Set([...extracted, ...sources]));
    if (merged.length !== sources.length || merged.some((s, idx) => s !== sources[idx])) {
      saveStoredSources(merged);
      onUpdateSources(merged);
    }

    if (!options?.skipAutoSync) {
      onProblemsSaved?.(newProbs);
    }
    diagEnd(diagId, { count: newProbs.length });
  }, [sources, onUpdateSources, onProblemsSaved]);

  const saveProblemsRef = useRef(saveProblems);
  saveProblemsRef.current = saveProblems;

  // Set default active problem
  useEffect(() => {
    if (problems.length > 0 && !activeProblemId) {
      setActiveProblemId(problems[0].id);
    }
  }, [problems, activeProblemId]);

  const activeProblem = useMemo(() => {
    return problems.find((p) => p.id === activeProblemId) || null;
  }, [problems, activeProblemId]);

  // Sync temp memo state values with currently active problem
  useEffect(() => {
    if (activeProblem) {
      setTempInsightMemo(activeProblem.insightMemo || '');
      setTempInsightMemoFile(null);
    } else {
      setTempInsightMemo('');
      setTempInsightMemoFile(null);
    }
    setCopiedProblemText(false);
    setSelectedQuestionQuotes([]);
  }, [activeProblemId]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (copyProblemTimeoutRef.current) clearTimeout(copyProblemTimeoutRef.current);
      if (geminiDownloadTimeoutRef.current) clearTimeout(geminiDownloadTimeoutRef.current);
    };
  }, []);

  // Copy active problem text
  const handleCopyActiveProblemText = async () => {
    if (!activeProblem) return;
    const textToCopy = (
      extractEffectiveProblemText(activeProblem) ||
      activeProblem.problemText ||
      activeProblem.title ||
      ''
    ).trim();
    if (!textToCopy) return;

    const success = await copyToClipboard(textToCopy);
    if (success) {
      if (copyProblemTimeoutRef.current) clearTimeout(copyProblemTimeoutRef.current);
      setCopiedProblemText(true);
      copyProblemTimeoutRef.current = setTimeout(() => {
        setCopiedProblemText(false);
      }, 2000);
    }
  };

  // Download active problem as Gemini markdown
  const handleDownloadActiveProblemGemini = (folders: ProblemFolder[]) => {
    if (!activeProblem) return;
    try {
      const filename = downloadSingleProblemMarkdown(activeProblem, folders);
      if (geminiDownloadTimeoutRef.current) clearTimeout(geminiDownloadTimeoutRef.current);
      setDownloadedGeminiFilename(filename);
      geminiDownloadTimeoutRef.current = setTimeout(() => {
        setDownloadedGeminiFilename(null);
      }, 3500);
    } catch (err) {
      console.error('Failed to download Gemini Markdown:', err);
    }
  };

  // Insight memo commits
  const commitInsightMemo = (val: string, targetProblemId?: string) => {
    const curActiveId = targetProblemId || activeProblemIdRef.current;
    if (!curActiveId) return;
    if (curActiveId === activeProblemIdRef.current) {
      setTempInsightMemo(val);
    }

    const currentList = problemsRef.current;
    const currentActiveProb = currentList.find(p => p.id === curActiveId);
    if (currentActiveProb && currentActiveProb.insightMemo === val) return;

    const now = new Date().toISOString();
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        // 気づきメモは印ファイル側。問題の updatedAt は進めない（v237）
        return stampProblemMarks(
          { ...p, insightMemo: val, memoUpdatedAt: now },
          ['insightMemo'],
          now
        );
      }
      return p;
    });
    saveProblemsRef.current(updatedProblems);
  };

  const commitInsightMemoFile = (_file: FilePayload | null) => {
    setTempInsightMemoFile(null);
    const curActiveId = activeProblemIdRef.current;
    if (!curActiveId) return;

    const currentList = problemsRef.current;
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        return {
          ...p,
          insightMemoFile: null,
        };
      }
      return p;
    });
    saveProblemsRef.current(updatedProblems);
  };

  // Selection quote added to problem memo
  const handleAddQuoteToProblemMemo = (quotedText: string, targetProblemId?: string | null) => {
    const currentList = problemsRef.current;
    const curActiveId = activeProblemIdRef.current;
    const targetProblem =
      (targetProblemId ? currentList.find((p) => p.id === targetProblemId) : null) || (curActiveId ? currentList.find(p => p.id === curActiveId) : null);
    if (!targetProblem) return;

    const formattedQuote = quotedText.startsWith('>')
      ? quotedText
      : formatAsMarkdownQuote(quotedText);

    const now = new Date().toISOString();
    if (curActiveId && targetProblem.id === curActiveId) {
      const current = (tempInsightMemo || '').trim();
      const updated = current ? `${current}\n\n${formattedQuote}` : formattedQuote;
      commitInsightMemo(updated);
    } else {
      const updatedProblems = currentList.map((p) => {
        if (p.id === targetProblem.id) {
          const current = (p.insightMemo || '').trim();
          const updated = current ? `${current}\n\n${formattedQuote}` : formattedQuote;
          return stampProblemMarks({ ...p, insightMemo: updated, memoUpdatedAt: now }, ['insightMemo'], now);
        }
        return p;
      });
      saveProblemsRef.current(updatedProblems);
    }
  };

  // Problem edit save
  const handleSaveProblemEdit = (data: {
    title: string;
    university: string;
    field: string;
    problemText: string;
    folderId?: string | null;
    folderIds?: string[];
  }) => {
    const curActiveId = activeProblemIdRef.current;
    if (!curActiveId) return;
    const normalized = normalizeProblemFolderIds(data.folderIds, data.folderId);
    const currentList = problemsRef.current;
    const target = currentList.find((p) => p.id === curActiveId);
    if (!target) return;

    const newTitle = data.title.trim() || target.title;
    const newUniversity = data.university.trim() || target.university;
    const newField = data.field;
    const newProblemText = data.problemText;
    const newFolderId = normalized.folderId;
    const newFolderIds = normalized.folderIds;

    const isFolderIdsEqual =
      (target.folderIds || []).length === newFolderIds.length &&
      (target.folderIds || []).every((fid, idx) => fid === newFolderIds[idx]);

    const isChanged =
      target.title !== newTitle ||
      target.university !== newUniversity ||
      target.field !== newField ||
      target.problemText !== newProblemText ||
      target.folderId !== newFolderId ||
      !isFolderIdsEqual;

    if (!isChanged) return;

    const now = new Date().toISOString();
    const bodyChanged =
      target.title !== newTitle ||
      target.university !== newUniversity ||
      target.field !== newField ||
      target.problemText !== newProblemText;
    const foldersChanged = target.folderId !== newFolderId || !isFolderIdsEqual;
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        const next = {
          ...p,
          title: newTitle,
          university: newUniversity,
          field: newField,
          problemText: newProblemText,
          folderId: newFolderId,
          folderIds: newFolderIds,
          // フォルダだけの変更では問題の updatedAt を進めない（v237）
          updatedAt: bodyChanged ? now : p.updatedAt,
        };
        return foldersChanged ? stampProblemMarks(next, ['folderIds'], now) : next;
      }
      return p;
    });
    saveProblemsRef.current(updatedProblems);
  };

  // Register new problem locally without external API call
  const handleAddProblem = async (data: {
    problemText: string;
    problemFile?: FilePayload | null;
    university: string;
    field: string;
    folderId?: string | null;
    folderIds?: string[];
    title?: string;
    analysisResult?: string;
    breakthroughPoint?: string;
    strategyAndBreakthrough?: string;
    metaSolutionRule?: string;
  }): Promise<MathProblem> => {
    setApiError(null);
    try {
      const normalizedFolders = normalizeProblemFolderIds(data.folderIds, data.folderId);
      const effectiveText = (data.problemText || '').trim();

      const now = new Date().toISOString();
      const newId = `math_md_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const newProblem: MathProblem = {
        id: newId,
        title: (data.title && data.title.trim())
          ? data.title.trim()
          : (effectiveText
            ? effectiveText.substring(0, 30).replace(/\n/g, ' ') +
              (effectiveText.length > 30 ? '...' : '')
            : `${data.university || '無題の大学'} [${data.field || 'その他'}]`),
        university: data.university || '出典不明',
        field: data.field || 'その他',
        problemText: effectiveText,
        problemFile: data.problemFile || null,
        folderId: normalizedFolders.folderId,
        folderIds: normalizedFolders.folderIds,
        createdAt: now,
        updatedAt: now,
        isWeak: false,
        isFavorite: false,
        masteryStatus: 'unattempted',
        analysisResult: data.analysisResult || '',
        breakthroughPoint: data.breakthroughPoint || '',
        strategyAndBreakthrough: data.strategyAndBreakthrough || '',
        metaSolutionRule: data.metaSolutionRule || '',
        chatHistory: [],
      };

      const updatedProbs = [newProblem, ...problemsRef.current];
      saveProblems(updatedProbs);
      setActiveProblemId(newProblem.id);
      return newProblem;
    } catch (err: any) {
      console.error('handleAddProblem error:', err);
      setApiError(`問題の追加に失敗しました: ${err.message || ''}`);
      throw err;
    }
  };

  // Register multiple new problems in a single batch operation without triggering auto-sync
  const handleBatchAddProblems = async (items: Array<{
    title: string;
    university: string;
    field: string;
    problemText: string;
    folderIds?: string[];
    analysisResult: string;
    breakthroughPoint?: string;
    strategyAndBreakthrough?: string;
    metaSolutionRule?: string;
  }>): Promise<{
    successCount: number;
    failedCount: number;
    errors: Array<{ title: string; reason: string }>;
    createdProblems: MathProblem[];
  }> => {
    setApiError(null);
    const now = new Date().toISOString();
    const createdProblems: MathProblem[] = [];
    const errors: Array<{ title: string; reason: string }> = [];

    items.forEach((data, idx) => {
      try {
        const normalizedFolders = normalizeProblemFolderIds(data.folderIds);
        const effectiveText = (data.problemText || '').trim();
        const newId = `math_md_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`;
        const problem: MathProblem = {
          id: newId,
          title: (data.title && data.title.trim())
            ? data.title.trim()
            : (effectiveText
              ? effectiveText.substring(0, 30).replace(/\n/g, ' ') + (effectiveText.length > 30 ? '...' : '')
              : `${data.university || '無題の大学'} [${data.field || 'その他'}]`),
          university: data.university || '',
          field: data.field || '',
          problemText: effectiveText,
          problemFile: null,
          folderId: normalizedFolders.folderId,
          folderIds: normalizedFolders.folderIds,
          createdAt: now,
          updatedAt: now,
          isWeak: false,
          isFavorite: false,
          masteryStatus: 'unattempted',
          analysisResult: data.analysisResult || '',
          breakthroughPoint: data.breakthroughPoint || '',
          strategyAndBreakthrough: data.strategyAndBreakthrough || '',
          metaSolutionRule: data.metaSolutionRule || '',
          chatHistory: [],
        };
        createdProblems.push(problem);
      } catch (err: any) {
        errors.push({
          title: data.title || `問題 #${idx + 1}`,
          reason: err?.message || 'オブジェクト生成エラー',
        });
      }
    });

    if (createdProblems.length > 0) {
      const updatedProbs = [...createdProblems, ...problemsRef.current];
      // Save to IndexedDB, skip Gist auto sync as specified
      saveProblems(updatedProbs, { skipAutoSync: true });
      setActiveProblemId(createdProblems[0].id);
    }

    return {
      successCount: createdProblems.length,
      failedCount: errors.length,
      errors,
      createdProblems,
    };
  };

  // Add an external AI Q&A exchange to active problem's chat history
  const handleAddExternalExchange = (
    question: string,
    aiResponse: string,
    aiModelName?: string,
    _attachedFile?: FilePayload | null,
    questionType?: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | 'general'
  ) => {
    if (!activeProblem) return;

    const userMsg: ChatMessage = {
      id: 'ext_user_' + Date.now(),
      role: 'user',
      text: question.trim() || '（外部AIへの質問）',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachedFile: null,
      questionType: questionType || 'doubt',
    };

    const modelMsg: ChatMessage = {
      id: 'ext_model_' + (Date.now() + 1),
      role: 'model',
      text: aiResponse.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      aiModelName: aiModelName || '外部AI',
      questionType: questionType || 'doubt',
    };

    const curActiveId = activeProblemIdRef.current;
    if (!curActiveId) return;

    const now = new Date().toISOString();
    const currentList = problemsRef.current;
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        return {
          ...p,
          chatHistory: [...(p.chatHistory || []), userMsg, modelMsg],
          updatedAt: now,
        };
      }
      return p;
    });

    saveProblemsRef.current(updatedProblems);
  };

  // Delete an individual chat message from active problem
  const handleDeleteChatMessage = (messageId: string) => {
    const curActiveId = activeProblemIdRef.current;
    if (!curActiveId) return;

    const currentList = problemsRef.current;
    const target = currentList.find((p) => p.id === curActiveId);
    if (!target) return;
    const hasMsg = (target.chatHistory || []).some((msg) => msg.id === messageId);
    if (!hasMsg) return;
    // チャット削除の墓標（v290）: 他端末から復活しないようにする
    recordLocalDeletedChatMessage(curActiveId, messageId);

    const now = new Date().toISOString();
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        return {
          ...p,
          chatHistory: (p.chatHistory || []).filter((msg) => msg.id !== messageId),
          updatedAt: now,
        };
      }
      return p;
    });

    saveProblemsRef.current(updatedProblems);
  };

  // Edit an individual chat message text
  const handleEditChatMessage = (messageId: string, newText: string) => {
    const curActiveId = activeProblemIdRef.current;
    if (!curActiveId) return;

    const currentList = problemsRef.current;
    const target = currentList.find((p) => p.id === curActiveId);
    if (!target) return;
    const msg = (target.chatHistory || []).find((m) => m.id === messageId);
    if (!msg || msg.text === newText) return;

    const now = new Date().toISOString();
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        return {
          ...p,
          chatHistory: (p.chatHistory || []).map((m) =>
            m.id === messageId ? { ...m, text: newText } : m
          ),
          updatedAt: now,
        };
      }
      return p;
    });

    saveProblemsRef.current(updatedProblems);
  };

  // Clear all chat history for active problem
  const handleClearChatHistory = useCallback(() => {
    const curActiveId = activeProblemIdRef.current;
    if (!curActiveId) return;

    const currentList = problemsRef.current;
    const target = currentList.find((p) => p.id === curActiveId);
    if (!target || !target.chatHistory || target.chatHistory.length === 0) return;
    recordLocalDeletedChatMessages(curActiveId, target.chatHistory.map((m) => m.id));

    const now = new Date().toISOString();
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        return {
          ...p,
          chatHistory: [],
          updatedAt: now,
        };
      }
      return p;
    });

    saveProblemsRef.current(updatedProblems);
  }, []);

  const handleSetMasteryStatus = useCallback((id: string, status: MasteryStatus) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const currentStatus = getMasteryStatus(target);
      if (currentStatus === status && target.isWeak === (status === 'failed')) {
        return prevProblems;
      }
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) => {
        if (p.id === id) {
          return stampProblemMarks(
            { ...p, masteryStatus: status, isWeak: status === 'failed' },
            ['masteryStatus', 'isWeak'],
            now
          );
        }
        return p;
      });
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  // 「今日の復習」用: 問題の復習スケジュールを更新する（undefined で登録解除）
  // スケジュールを書き込む操作（追加・評価・先送り・前倒し）は「復習に入れる」
  // 意思表示なので、「復習から外す」フラグ（reviewExcluded）は一緒に解除する。
  const handleUpdateProblemReview = useCallback((id: string, reviewState: ReviewState | undefined) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, reviewState, reviewExcluded: reviewState === undefined ? p.reviewExcluded : false, updatedAt: now };
        return reviewState === undefined ? next : stampProblemMarks(next, ['reviewExcluded'], now);
      });
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  // 「復習から外す」: スケジュールを解除し、除外フラグを立てる。
  // 要復習・お気に入り由来でも一覧に戻らない（フラグは問題データとして同期される）。
  // 恒久的な除外ではなく、「復習に追加」すればフラグは解除されて再登録できる。
  const handleRemoveProblemFromReview = useCallback((id: string) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) =>
        p.id === id
          ? stampProblemMarks({ ...p, reviewState: undefined, reviewExcluded: true, updatedAt: now }, ['reviewExcluded'], now)
          : p
      );
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  // Gemini Decision のメタ解法精査キャッシュを問題に保存する（undefined で消去）
  const handleUpdateProblemDecision = useCallback((id: string, decisionRefinement: DecisionRefinement | undefined) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) =>
        p.id === id ? { ...p, decisionRefinement, updatedAt: now } : p
      );
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  // Gemini Decision の類題精査キャッシュを問題に保存する（undefined で消去）
  const handleUpdateProblemSimilar = useCallback((id: string, similarRefinement: SimilarRefinement | undefined) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) =>
        p.id === id ? { ...p, similarRefinement, updatedAt: now } : p
      );
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  const handleCycleMasteryStatus = useCallback((id: string) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const current = getMasteryStatus(target);
      const next = getNextMasteryStatus(current);
      if (current === next && target.isWeak === (next === 'failed')) {
        return prevProblems;
      }
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) => {
        if (p.id === id) {
          return stampProblemMarks(
            { ...p, masteryStatus: next, isWeak: next === 'failed' },
            ['masteryStatus', 'isWeak'],
            now
          );
        }
        return p;
      });
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  const handleToggleWeak = useCallback((id: string) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const nextIsWeak = !target.isWeak;
      const nextStatus: MasteryStatus = nextIsWeak ? 'failed' : 'unattempted';
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) => {
        if (p.id === id) {
          return stampProblemMarks(
            { ...p, isWeak: nextIsWeak, masteryStatus: nextStatus },
            ['isWeak', 'masteryStatus'],
            now
          );
        }
        return p;
      });
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  const handleToggleFavorite = useCallback((id: string) => {
    setProblems((prevProblems) => {
      const target = prevProblems.find((p) => p.id === id);
      if (!target) return prevProblems;
      const now = new Date().toISOString();
      const updated = prevProblems.map((p) => {
        if (p.id === id) {
          return stampProblemMarks({ ...p, isFavorite: !p.isFavorite }, ['isFavorite'], now);
        }
        return p;
      });
      problemsRef.current = updated;
      lastPersistedRef.current = updated;
      persistProblemsWithNotice(updated);
      return updated;
    });
  }, []);

  const handleDeleteProblem = useCallback((id: string) => {
    const diagId = diagStart('delete_problem', { id });
    recordLocalDeletedProblemId(id);
    const currentList = problemsRef.current;
    const filtered = currentList.filter((p) => p.id !== id);
    saveProblemsRef.current(filtered);
    setActiveProblemId((prevActive) => (prevActive === id ? (filtered.length > 0 ? filtered[0].id : null) : prevActive));
    diagEnd(diagId, { id, remainingCount: filtered.length });
  }, []);

  const handleBatchDeleteProblems = useCallback((problemIds: string[]) => {
    problemIds.forEach((id) => recordLocalDeletedProblemId(id));
    const idSet = new Set(problemIds);
    const currentList = problemsRef.current;
    const updated = currentList.filter((p) => !idSet.has(p.id));
    saveProblemsRef.current(updated);
    setActiveProblemId((prevActive) => (prevActive && idSet.has(prevActive) ? (updated[0]?.id || null) : prevActive));
  }, []);

  const handleSaveQuizMemo = useCallback((problemId: string, memoText: string) => {
    const now = new Date().toISOString();
    const currentList = problemsRef.current;
    const currentProb = currentList.find((p) => p.id === problemId);
    if (currentProb && currentProb.insightMemo === memoText) return;

    const updatedProblems = currentList.map((p) => {
      if (p.id === problemId) {
        return stampProblemMarks(
          { ...p, insightMemo: memoText, memoUpdatedAt: now },
          ['insightMemo'],
          now
        );
      }
      return p;
    });
    saveProblemsRef.current(updatedProblems);
    if (activeProblemIdRef.current === problemId) {
      setTempInsightMemo(memoText);
    }
  }, []);

  const handleSaveQuizMemoFile = useCallback((_problemId: string, _file: FilePayload | null) => {
    // Media files abolished - keep null
    setTempInsightMemoFile(null);
  }, []);

  const handleUpdateProblemMemo = useCallback((
    problemId: string,
    memoText: string,
    _memoFile?: FilePayload | null
  ) => {
    const now = new Date().toISOString();
    const currentList = problemsRef.current;
    const updatedProblems = currentList.map((p) => {
      if (p.id === problemId) {
        return stampProblemMarks(
          { ...p, insightMemo: memoText, insightMemoFile: null, memoUpdatedAt: now },
          ['insightMemo'],
          now
        );
      }
      return p;
    });
    saveProblemsRef.current(updatedProblems);
    if (activeProblemIdRef.current === problemId) {
      setTempInsightMemo(memoText);
      setTempInsightMemoFile(null);
    }
  }, []);

  // Batch rename/replace a source name across all problems
  const handleBatchRenameSource = (oldSource: string, newSource: string) => {
    const trimmedOld = oldSource.trim();
    const trimmedNew = newSource.trim();
    if (!trimmedOld || !trimmedNew || trimmedOld === trimmedNew) return;

    const currentList = problemsRef.current;
    const updated = currentList.map((p) => {
      if (p.university && p.university.includes(trimmedOld)) {
        return {
          ...p,
          university: p.university.replaceAll(trimmedOld, trimmedNew),
          updatedAt: new Date().toISOString(),
        };
      }
      return p;
    });
    saveProblemsRef.current(updated);
  };

  // Update active problem explanation from external AI (Markdown or JSON)
  const handleUpdateActiveProblemExplanation = (
    updatedFields: Partial<MathProblem>,
    targetProblemId?: string
  ) => {
    const curActiveId = targetProblemId || activeProblemIdRef.current;
    if (!curActiveId) {
      throw new Error('更新対象の問題IDが指定されていません。');
    }
    const currentList = problemsRef.current;
    const targetProblem = currentList.find((p) => p.id === curActiveId);
    if (!targetProblem) {
      throw new Error(`対象の問題（ID: ${curActiveId}）が見つかりません。`);
    }

    clearProblemUtilsCache();

    const now = new Date().toISOString();
    const changedMarkFields = PROBLEM_MARK_FIELDS.filter((f) => f in updatedFields);
    const onlyMarks =
      changedMarkFields.length > 0 &&
      Object.keys(updatedFields).every(
        (k) => (PROBLEM_MARK_FIELDS as string[]).includes(k) || k === 'memoUpdatedAt' || k === 'folderId'
      );
    const updatedProblems = currentList.map((p) => {
      if (p.id === curActiveId) {
        const next = {
          ...p,
          ...updatedFields,
          updatedAt: onlyMarks ? p.updatedAt : now,
        };
        return changedMarkFields.length > 0
          ? stampProblemMarks(next, changedMarkFields, now)
          : next;
      }
      return p;
    });
    saveProblemsRef.current(updatedProblems);
    if (activeProblemIdRef.current !== curActiveId) {
      setActiveProblemId(curActiveId);
    }
    onScrollToProblem?.();
  };

  // Data Management: Merge Import
  const handleImportMerge = (
    importedProblems: MathProblem[],
    importedTags: string[],
    importedCrossNotes?: CrossProblemNote[],
    importedFolders?: ProblemFolder[]
  ) => {
    const existingIds = new Set(problems.map((p) => p.id));
    const newItems: MathProblem[] = [];

    importedProblems.forEach((imp, idx) => {
      const safeId =
        imp.id && !existingIds.has(imp.id)
          ? imp.id
          : `math_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`;

      const newItem: MathProblem = {
        ...imp,
        id: safeId,
      };
      newItems.push(newItem);
      existingIds.add(safeId);
    });

    const mergedProblems = [...problems, ...newItems];
    saveProblems(mergedProblems);

    // Merge tags
    if (importedTags && importedTags.length > 0) {
      const mergedTags = Array.from(new Set([...tags, ...importedTags]));
      onUpdateTags(mergedTags);
    }

    // Merge folders
    if (importedFolders && importedFolders.length > 0) {
      onImportMergeFolders?.(importedFolders);
    }

    // Merge cross notes
    if (importedCrossNotes && importedCrossNotes.length > 0) {
      onImportMergeCrossNotes?.(importedCrossNotes);
    }

    if (newItems.length > 0) {
      setActiveProblemId(newItems[newItems.length - 1].id);
    }
  };

  // Data Management: Overwrite Import
  // options.preserveActiveProblem は受信合体の適用（App の onMergeCloudData）
  // だけが立てる。合体後も開いている問題が残っていれば切り替えない
  // （解説を読んでいる最中の自動受信で先頭の問題へ飛ばない。v300）。
  // ファイルからの上書き取り込み・復元は従来通り先頭の問題へ移る。
  const handleImportOverwrite = (
    importedProblems: MathProblem[],
    importedTags: string[],
    importedCrossNotes?: CrossProblemNote[],
    importedFolders?: ProblemFolder[],
    options?: { preserveActiveProblem?: boolean }
  ) => {
    saveProblems(importedProblems);
    if (importedTags && importedTags.length > 0) {
      onUpdateTags(importedTags);
    }
    if (importedFolders) {
      onImportOverwriteFolders?.(importedFolders);
    }
    if (importedCrossNotes) {
      onImportOverwriteCrossNotes?.(importedCrossNotes);
    }
    const nextActiveProblemId = resolveActiveProblemIdOnOverwrite(
      importedProblems,
      activeProblemIdRef.current,
      !!options?.preserveActiveProblem
    );
    // undefined は「今の問題を開き続ける」。setActiveProblemId 自体を
    // 呼ばないので、問題切り替え時のスクロールも起きない。
    if (nextActiveProblemId !== undefined) {
      setActiveProblemId(nextActiveProblemId);
    }
  };

  // Data Management: Reset to default
  const handleResetToDefault = () => {
    saveProblems(INITIAL_PROBLEMS);
    const defaultTags = [
      '確率',
      '微積分',
      '整数',
      '数列',
      '極限',
      '極限・微積分',
      'ベクトル',
      '二次曲線',
      '複素数平面',
      'その他',
    ];
    onUpdateTags(defaultTags);
    setActiveProblemId(INITIAL_PROBLEMS[0]?.id || null);
    onResetFolders?.();
    onResetCrossNotes?.();
  };

  return {
    problems,
    setProblems,
    activeProblemId,
    setActiveProblemId,
    activeProblem,
    apiError,
    setApiError,
    isInitialized,
    copiedProblemText,
    downloadedGeminiFilename,
    tempInsightMemo,
    tempInsightMemoFile,
    selectedQuestionQuotes,
    setSelectedQuestionQuotes,
    saveProblems,
    handleCopyActiveProblemText,
    handleDownloadActiveProblemGemini,
    commitInsightMemo,
    commitInsightMemoFile,
    handleAddQuoteToProblemMemo,
    handleSaveProblemEdit,
    handleAddProblem,
    handleBatchAddProblems,
    handleAddExternalExchange,
    handleDeleteChatMessage,
    handleEditChatMessage,
    handleClearChatHistory,
    handleToggleWeak,
    handleToggleFavorite,
    handleSetMasteryStatus,
    handleUpdateProblemReview,
    handleRemoveProblemFromReview,
    handleUpdateProblemDecision,
    handleUpdateProblemSimilar,
    handleCycleMasteryStatus,
    handleDeleteProblem,
    handleBatchDeleteProblems,
    handleSaveQuizMemo,
    handleSaveQuizMemoFile,
    handleUpdateProblemMemo,
    handleBatchRenameSource,
    handleUpdateActiveProblemExplanation,
    handleImportMerge,
    handleImportOverwrite,
    handleResetToDefault,
  };
}
