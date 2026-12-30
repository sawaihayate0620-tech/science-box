import React, { useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FileInput,
  FileOutput,
  Heart,
  Layers,
  Pencil,
  Play,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { MathProblem } from '../types';
import {
  buildImportedMistakeRecords,
  MISTAKE_DROPPED_LAYER_LABELS,
  MISTAKE_KIND_LABELS,
  MISTAKE_RECORD_INSTRUCTION,
  subjectMistakeCategoryDef,
  type MistakeKind,
  type MistakeDroppedLayer,
  type SubjectMistakeCategory,
  type MistakeRecord,
} from '../lib/mistakeRecords';
import {
  groupSelectedMistakesByProblem,
  selectedMistakeSectionLabel,
  type SelectedMistake,
} from '../lib/selectedMistakes';
import {
  buildIntegratedMistakeEntries,
  buildMistakeShelf,
  filterMistakeRecordEntries,
  filterShelfEntries,
  museMistakeHeadline,
  type IntegratedMistakeEntry,
  type MistakeRecordListFilter,
} from '../lib/mistakeShelf';
import { problemTextExcerpt } from '../lib/problemExcerpt';
import { buildMistakeAnalysisExport } from '../lib/mistakeExport';
import MistakeRecordCard from './MistakeRecordCard';
import FoldBar from './FoldBar';
import { parseProblemFields } from '../lib/tagUtils';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { RenderMarkdown, renderBoldAndMathInline } from '../lib/math';
import { copyToClipboard } from '../lib/selectionQuoteUtils';
import type { MistakePatternDoc } from '../lib/mistakePatterns';
import type { ImportFeedbackResult } from '../hooks/useMistakePatterns';
import {
  buildMistakeJudgment,
  filterProblemsForMistakeJudgment,
  listCurrentRiskyEntries,
  selectMistakeJudgmentTargets,
  type MistakeJudgment,
} from '../lib/mistakeJudgments';
import { getStoredDecisionApiKey, judgeMistakePatterns, prepareMistakeJudgeInput } from '../lib/decisionClient';
import { stuckMemoSourceLabel, type StuckMemo, type StuckMemoSource } from '../lib/stuckMemos';
import {
  loadPatrolWriter,
  type MusePatrolAuthor,
  type MusePatrolProblemNote,
  type MusePatrolReply,
} from '../lib/musePatrol';
import { AuthorBadge, ReplyBox, ReplyList } from './MuseNoteTab';
import { CollapsibleMarkdown } from './CollapsibleMarkdown';
import { hasExplanationAnchor } from '../lib/explanationAnchor';

interface StuckPointsViewProps {
  problems: MathProblem[];
  onOpenProblem: (id: string) => void;
  /** ミス記録の目印から解説の該当箇所へ（v417） */
  onOpenExplanationAnchor?: (problemId: string, anchor: { explanationSectionTitle?: string; explanationQuote?: string }) => void;
  /** 選択式ミス記録（解説から選んだ段落） */
  selectedMistakes?: SelectedMistake[];
  /** 選択式ミス記録の削除・コメント編集（棚の展開表示から使う） */
  onDeleteSelectedMistake?: (id: string) => void;
  onUpdateSelectedMistakeComment?: (id: string, comment: string) => void;
  /** 選択式ミス記録の引用文の修正（v365） */
  onUpdateSelectedMistakeQuote?: (id: string, quoteText: string) => void;
  /** 本番ミス記録（取り込み・削除ハンドラとセットで渡す） */
  mistakeRecords?: MistakeRecord[];
  onAddMistakeRecords?: (records: MistakeRecord[]) => void;
  onDeleteMistakeRecord?: (id: string) => void;
  /** ミス記録メモ（解いていて詰まった場所を本人が書いた記録） */
  stuckMemos?: StuckMemo[];
  /** ミス記録を書く窓を開く（App が持つ共通ダイアログへ） */
  onWriteStuckMemo?: (problem: MathProblem, source: StuckMemoSource) => void;
  onDeleteStuckMemo?: (memoId: string) => void;
  onUpdateStuckMemoText?: (memoId: string, text: string) => void;
  /** 外部AIフィードバックの判定用パターンと取り込み・削除（任意） */
  patternDoc?: MistakePatternDoc | null;
  onImportFeedback?: (text: string) => ImportFeedbackResult;
  onImportAnalysisOnly?: (text: string) => MistakePatternDoc;
  onDeletePattern?: (patternId: string) => void;
  /** 内部AI「ミスりそう」判定キャッシュと保存（任意） */
  mistakeJudgments?: MistakeJudgment[];
  onSaveMistakeJudgment?: (judgment: MistakeJudgment) => void;
  /** 巡回の問題ごと書き込み（展開表示の中に出す。任意） */
  museProblemNotesByProblem?: Record<string, MusePatrolProblemNote[]>;
  museRepliesByTargetId?: Record<string, MusePatrolReply[]>;
  onAddMuseReply?: (targetType: 'entry' | 'comment' | 'problemNote', targetId: string, body: string, author: MusePatrolAuthor) => void;
  onDeleteMuseReply?: (replyId: string) => void;
  /** 自分の復習リスト（入っている問題IDと、入れる窓を開くハンドラ。任意） */
  ownReviewProblemIds?: Set<string>;
  onRequestAddOwnReview?: (problem: MathProblem) => void;
  /** 窓を出さずワンタップで復習リストへ入れる（理由はミス記録側の文章を流用。任意） */
  onAddOwnReviewDirect?: (problem: MathProblem, reason: string) => void;
}

interface ImportSummary {
  added: number;
  linked: number;
  unlinkedTitles: string[];
  skipped: number;
}


/**
 * 「ミス記録」画面。
 * アプリは詰まりの判定・採点をしない。ここは「ミス記録・本番ミスが
 * ある問題」の棚と、外部AIに分析させる材料の書き出し置き場。
 * v45 の本番ミス記録の取り込み・一覧はこの画面に残す。
 */
export default function StuckPointsView({
  problems,
  onOpenProblem,
  onOpenExplanationAnchor,
  selectedMistakes = [],
  onDeleteSelectedMistake,
  onUpdateSelectedMistakeComment,
  onUpdateSelectedMistakeQuote,
  mistakeRecords = [],
  onAddMistakeRecords,
  onDeleteMistakeRecord,
  stuckMemos = [],
  onWriteStuckMemo,
  onDeleteStuckMemo,
  onUpdateStuckMemoText,
  patternDoc = null,
  onImportFeedback,
  onImportAnalysisOnly,
  onDeletePattern,
  mistakeJudgments = [],
  onSaveMistakeJudgment,
  museProblemNotesByProblem,
  museRepliesByTargetId,
  onAddMuseReply,
  onDeleteMuseReply,
  ownReviewProblemIds,
  onRequestAddOwnReview,
  onAddOwnReviewDirect,
}: StuckPointsViewProps) {
  const [importText, setImportText] = useState('');
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [instructionCopied, setInstructionCopied] = useState(false);
  const [filterUniversity, setFilterUniversity] = useState('');
  const [filterFields, setFilterFields] = useState<string[]>([]);
  const [recordFilter, setRecordFilter] = useState<MistakeRecordListFilter>('all');
  const [exportCopied, setExportCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  // UI整理 段階2（v281）: 作業箱4つ（書き出し・取り込み×2・判定）を1箱にまとめて畳む。
  const [workOpen, setWorkOpen] = useState(false);
  // 巡回の書き込みへの返信まわり
  const [patrolWriter] = useState<MusePatrolAuthor>(() => loadPatrolWriter());
  const [pnoteConfirmDeleteId, setPnoteConfirmDeleteId] = useState<string | null>(null);

  // --- フィードバック取り込み ---
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackResult, setFeedbackResult] = useState<
    | { kind: 'ok'; count: number }
    | { kind: 'no-patterns' }
    | { kind: 'analysis-only' }
    | null
  >(null);
  const [showAnalysis, setShowAnalysis] = useState(false);

  // --- 「ミスりそう」判定 ---
  const [judgeUniversity, setJudgeUniversity] = useState('');
  const [judgeFields, setJudgeFields] = useState<string[]>([]);
  const [judgeRunning, setJudgeRunning] = useState(false);
  const judgeStopRef = useRef(false);
  const [judgeProgress, setJudgeProgress] = useState<{ processed: number; already: number; total: number } | null>(null);
  const [judgeNote, setJudgeNote] = useState<string | null>(null);
  const judgeFailedRef = useRef<Set<string>>(new Set());

  const judgeUniversities = useMemo(() => {
    const set = new Set<string>();
    for (const p of problems) if (p.university) set.add(p.university);
    return Array.from(set).sort();
  }, [problems]);
  const judgeFieldOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of problems) for (const f of parseProblemFields(p.field)) set.add(f);
    return Array.from(set).sort();
  }, [problems]);
  const judgeScopeProblems = useMemo(
    () => filterProblemsForMistakeJudgment(problems, { university: judgeUniversity || undefined, fields: judgeFields }),
    [problems, judgeUniversity, judgeFields]
  );
  const judgeTargets = useMemo(
    () => (patternDoc ? selectMistakeJudgmentTargets(judgeScopeProblems, mistakeJudgments, patternDoc) : []),
    [judgeScopeProblems, mistakeJudgments, patternDoc]
  );
  const riskyEntries = useMemo(
    () => listCurrentRiskyEntries(problems, mistakeJudgments, patternDoc),
    [problems, mistakeJudgments, patternDoc]
  );
  const hasDecisionApiKey = !!getStoredDecisionApiKey();

  const handleImportFeedback = () => {
    if (!feedbackText.trim() || !onImportFeedback) return;
    const result = onImportFeedback(feedbackText);
    if (result.ok) {
      setFeedbackResult({ kind: 'ok', count: result.doc.patterns.length });
      setFeedbackText('');
      setJudgeNote(null);
    } else {
      // パターンが取れなかった場合は保存しない（既存パターンを空で上書きしない）
      setFeedbackResult({ kind: 'no-patterns' });
    }
  };

  const handleImportAnalysisOnly = () => {
    if (!feedbackText.trim() || !onImportAnalysisOnly) return;
    onImportAnalysisOnly(feedbackText);
    setFeedbackResult({ kind: 'analysis-only' });
    setFeedbackText('');
  };

  const toggleJudgeField = (f: string) => {
    setJudgeFields((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]));
  };

  const runJudgment = async () => {
    if (judgeRunning || !patternDoc || !onSaveMistakeJudgment) return;
    const apiKey = getStoredDecisionApiKey();
    if (!apiKey) {
      setJudgeNote('AI精査のAPIキーが未設定です。問題詳細の「AI精査」でキーを保存してから実行してください。');
      return;
    }
    const doc = patternDoc;
    const targets = judgeTargets.filter((p) => !judgeFailedRef.current.has(p.id));
    const already = judgeScopeProblems.length - judgeTargets.length;
    if (targets.length === 0) {
      setJudgeNote(
        judgeTargets.length === 0 && judgeFailedRef.current.size > 0
          ? 'この範囲は判定済みです（失敗した問題は画面を開き直すと再試行できます）。'
          : 'この範囲はすべて判定済みです。'
      );
      return;
    }
    judgeStopRef.current = false;
    setJudgeRunning(true);
    setJudgeNote(null);
    setJudgeProgress({ processed: 0, already, total: judgeScopeProblems.length });
    let processed = 0;
    let stoppedReason: string | null = null;
    for (const target of targets) {
      if (judgeStopRef.current) {
        stoppedReason = '止めました。済んだ分の判定は保存されています。「判定する」を押せば続きから再開できます。';
        break;
      }
      const prepared = prepareMistakeJudgeInput(target);
      try {
        const answers = await judgeMistakePatterns(apiKey, prepared.input, doc.patterns);
        onSaveMistakeJudgment(buildMistakeJudgment(target.id, doc.versionId, prepared.contentHash, answers));
        processed += 1;
        setJudgeProgress({ processed, already, total: judgeScopeProblems.length });
      } catch (e: any) {
        const msg = e?.message || '判定に失敗しました';
        if (/429|無料枠|上限|rate/i.test(msg)) {
          stoppedReason = `無料枠の上限に当たりました：${msg} 済んだ分の判定は保存されています。時間を置いてから「判定する」を押せば続きから再開できます。`;
          break;
        }
        // それ以外の失敗はこの実行中だけスキップする（再表示で再試行できる）
        judgeFailedRef.current.add(target.id);
        processed += 1;
        setJudgeProgress({ processed, already, total: judgeScopeProblems.length });
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    setJudgeRunning(false);
    if (stoppedReason) setJudgeNote(stoppedReason);
    else setJudgeNote('判定が終わりました。');
  };

  const stopJudgment = () => {
    judgeStopRef.current = true;
  };

  const shelf = useMemo(
    () => buildMistakeShelf(problems, selectedMistakes, mistakeRecords),
    [problems, selectedMistakes, mistakeRecords]
  );

  // --- 棚の展開表示（行タップでミスの中身をその場で開く） ---
  const [expandedShelfIds, setExpandedShelfIds] = useState<Set<string>>(new Set());
  const [editingShelfCommentId, setEditingShelfCommentId] = useState<string | null>(null);
  const [shelfCommentDraft, setShelfCommentDraft] = useState('');
  // 引用文の修正（v365）
  const [editingShelfQuoteId, setEditingShelfQuoteId] = useState<string | null>(null);
  const [shelfQuoteDraft, setShelfQuoteDraft] = useState('');
  const toggleShelfExpanded = (id: string) => {
    setExpandedShelfIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const selectedByProblem = useMemo(
    () => groupSelectedMistakesByProblem(selectedMistakes),
    [selectedMistakes]
  );
  const importedByProblem = useMemo(() => {
    const map = new Map<string, MistakeRecord[]>();
    for (const r of mistakeRecords) {
      if (!r.problemId) continue;
      const arr = map.get(r.problemId);
      if (arr) arr.push(r);
      else map.set(r.problemId, [r]);
    }
    return map;
  }, [mistakeRecords]);
  const problemById = useMemo(() => new Map(problems.map((p) => [p.id, p])), [problems]);

  // --- 統合リスト（v355）: 君の記録と Muse の記録を分け、Muse の記録だけの
  // 問題も一覧に出す。並びはどちらか新しい方の記録の順。
  type IntegratedEntry = IntegratedMistakeEntry<MusePatrolProblemNote>;
  const integratedAll = useMemo<IntegratedEntry[]>(
    () => buildIntegratedMistakeEntries(problems, shelf, stuckMemos, museProblemNotesByProblem),
    [problems, shelf, stuckMemos, museProblemNotesByProblem]
  );
  const recordCounts = useMemo(
    () => ({
      all: integratedAll.length,
      ownNone: integratedAll.filter((entry) => entry.ownCount === 0).length,
      own: integratedAll.filter((entry) => entry.ownCount > 0).length,
      muse: integratedAll.filter((entry) => entry.museCount > 0).length,
    }),
    [integratedAll]
  );

  const shelfUniversities = useMemo(() => {
    const set = new Set<string>();
    for (const e of integratedAll) if (e.problem.university) set.add(e.problem.university);
    return Array.from(set).sort();
  }, [integratedAll]);
  const shelfFields = useMemo(() => {
    const set = new Set<string>();
    for (const e of integratedAll) for (const f of parseProblemFields(e.problem.field)) set.add(f);
    return Array.from(set).sort();
  }, [integratedAll]);

  const filteredIntegrated = useMemo(
    () =>
      filterShelfEntries(filterMistakeRecordEntries(integratedAll, recordFilter), {
        university: filterUniversity || undefined,
        fields: filterFields,
      }) as IntegratedEntry[],
    [integratedAll, recordFilter, filterUniversity, filterFields]
  );

  const [editingStuckMemoId, setEditingStuckMemoId] = useState<string | null>(null);
  const [stuckMemoDraft, setStuckMemoDraft] = useState('');
  const exportData = useMemo(
    () =>
      buildMistakeAnalysisExport(
        filteredIntegrated.filter((e) => e.badges.selectedCount + e.badges.importedCount > 0),
        selectedMistakes,
        mistakeRecords
      ),
    [filteredIntegrated, selectedMistakes, mistakeRecords]
  );

  const kindCounts = useMemo(() => {
    const counts = new Map<MistakeKind, number>();
    for (const r of mistakeRecords) counts.set(r.kind, (counts.get(r.kind) || 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [mistakeRecords]);

  const subjectCategoryCounts = useMemo(() => {
    const counts = new Map<SubjectMistakeCategory, number>();
    for (const r of mistakeRecords) {
      if (r.subjectCategory) counts.set(r.subjectCategory, (counts.get(r.subjectCategory) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [mistakeRecords]);

  const droppedLayerCounts = useMemo(() => {
    const counts = new Map<MistakeDroppedLayer, number>();
    for (const r of mistakeRecords) {
      if (r.droppedLayer) counts.set(r.droppedLayer, (counts.get(r.droppedLayer) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [mistakeRecords]);

  const handleCopyInstruction = async () => {
    const ok = await copyToClipboard(MISTAKE_RECORD_INSTRUCTION);
    if (ok) {
      setInstructionCopied(true);
      setTimeout(() => setInstructionCopied(false), 2000);
    }
  };

  const handleImport = () => {
    if (!importText.trim() || !onAddMistakeRecords) return;
    const result = buildImportedMistakeRecords(importText, problems);
    if (result.records.length > 0) {
      onAddMistakeRecords(result.records);
    }
    setImportSummary({
      added: result.records.length,
      linked: result.linkedCount,
      unlinkedTitles: result.records.filter((r) => !r.problemId).map((r) => r.problemTitle || '（問題名なし）'),
      skipped: result.skipped,
    });
    if (result.records.length > 0) setImportText('');
  };

  const handleCopyExport = async () => {
    const ok = await copyToClipboard(exportData.text);
    if (ok) {
      setExportCopied(true);
      setTimeout(() => setExportCopied(false), 2000);
    }
  };

  const toggleField = (f: string) => {
    setFilterFields((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]));
  };

  const renderMemoCard = (m: StuckMemo) => {
    const isEditing = editingStuckMemoId === m.id;
    const dateLabel = (m.createdAt || '').slice(0, 10).replace(/-/g, '/');
    return (
      <div key={m.id} className="border-l-2 border-indigo-200 pl-2.5">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[9px] font-extrabold bg-indigo-600 text-white px-1.5 py-0.1 rounded">ミス記録</span>
          <span className="text-[9px] font-bold bg-slate-100 text-slate-600 px-1 py-0.1 rounded">
            {stuckMemoSourceLabel(m.source)}
          </span>
          {dateLabel && <span className="text-[9px] font-bold text-slate-500">{dateLabel}</span>}
          <span className="flex-1" />
          {onDeleteStuckMemo && (
            <button
              type="button"
              data-stuck-delete={m.id}
              onClick={() => {
                void (async () => {
                  const ok = await confirmDialog({
                    title: 'ミス記録を削除しますか？',
                    message: 'このメモを削除します。',
                    confirmText: '削除する',
                    danger: true,
                  });
                  if (ok) onDeleteStuckMemo(m.id);
                })();
              }}
              className="min-h-[44px] px-2 py-0.5 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
              title="このメモを削除する"
            >
              <Trash2 className="w-3 h-3" /> 削除
            </button>
          )}
        </div>
        {isEditing ? (
          <div className="mt-2 space-y-2">
            <textarea
              value={stuckMemoDraft}
              onChange={(e) => setStuckMemoDraft(e.target.value)}
              rows={2}
              className="w-full text-xs leading-relaxed border border-amber-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-300 focus:border-amber-300"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-stuck-edit-save={m.id}
                onClick={() => {
                  onUpdateStuckMemoText?.(m.id, stuckMemoDraft);
                  setEditingStuckMemoId(null);
                }}
                className="min-h-[44px] px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
              >
                保存する
              </button>
              <button
                type="button"
                onClick={() => setEditingStuckMemoId(null)}
                className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
              >
                キャンセル
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-1.5 flex items-start gap-2">
            <p className="flex-1 min-w-0 text-[13px] leading-relaxed text-slate-700 whitespace-pre-wrap break-words">{m.text}</p>
            {onUpdateStuckMemoText && (
              <button
                type="button"
                data-stuck-edit={m.id}
                onClick={() => {
                  setEditingStuckMemoId(m.id);
                  setStuckMemoDraft(m.text);
                }}
                className="min-h-[44px] shrink-0 px-2 py-0.5 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                title="メモを編集する"
              >
                <Pencil className="w-3 h-3" /> 編集
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderShelfDetail = (entry: IntegratedEntry) => {
    const p = entry.problem;
    const selected = [...(selectedByProblem.get(p.id) || [])].sort(
      (a, b) => a.sectionIndex - b.sectionIndex || (a.createdAt < b.createdAt ? -1 : 1)
    );
    const imported = importedByProblem.get(p.id) || [];
    const fullProblemText = (extractEffectiveProblemText(p) || p.problemText || '').trim();
    return (
      <div data-shelf-detail={p.id} className="px-1 pb-3 pt-1 space-y-3">
        <section data-testid={`own-mistake-section-${p.id}`} className="rounded-xl border border-indigo-200 bg-indigo-50/30 px-3 py-3 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-extrabold bg-indigo-600 text-white px-2 py-0.5 rounded">君のミス記録</span>
            <span className="text-[10px] font-bold text-slate-500">{entry.ownCount} 件</span>
          </div>
          {entry.ownCount === 0 && (
            <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50 px-3 py-2.5 space-y-2">
              <p className="text-xs font-extrabold text-amber-800">まだ君のミス記録なし</p>
              {onWriteStuckMemo && (
                <button type="button" data-stuck-add={p.id} onClick={() => onWriteStuckMemo(p, 'manual')} className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95">ミス記録を書く</button>
              )}
            </div>
          )}
        {selected.map((r) => {
          const isEditing = editingShelfCommentId === r.id;
          const dateLabel = (r.createdAt || '').slice(0, 10).replace(/-/g, '/');
          return (
            <div key={r.id} className="border-l-2 border-indigo-200 pl-2.5">
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[9px] font-extrabold bg-indigo-600 text-white px-1.5 py-0.1 rounded">ミス記録</span>
                <span className="text-[9px] font-bold bg-slate-100 text-slate-600 px-1 py-0.1 rounded max-w-full truncate">
                  {selectedMistakeSectionLabel(r)}
                </span>
                {dateLabel && <span className="text-[9px] font-bold text-slate-500">{dateLabel}</span>}
                <span className="flex-1" />
                {onDeleteSelectedMistake && (
                  <button
                    type="button"
                    data-shelf-mistake-delete={r.id}
                    onClick={() => {
                      void (async () => {
                        const ok = await confirmDialog({
                          title: 'ミス記録を削除しますか？',
                          message: '解説から選んだこのミス記録を削除します。',
                          confirmText: '削除する',
                          danger: true,
                        });
                        if (ok) onDeleteSelectedMistake(r.id);
                      })();
                    }}
                    className="min-h-[44px] px-2 py-0.5 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                    title="このミス記録を削除する"
                  >
                    <Trash2 className="w-3 h-3" /> 削除
                  </button>
                )}
              </div>
              {editingShelfQuoteId === r.id ? (
                <div className="mt-1.5 space-y-2">
                  <textarea
                    value={shelfQuoteDraft}
                    onChange={(e) => setShelfQuoteDraft(e.target.value)}
                    rows={4}
                    data-testid={`shelf-mistake-quote-input-${r.id}`}
                    className="w-full text-[13px] leading-relaxed border border-indigo-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-testid={`shelf-mistake-quote-save-${r.id}`}
                      disabled={!shelfQuoteDraft.trim()}
                      onClick={() => {
                        onUpdateSelectedMistakeQuote?.(r.id, shelfQuoteDraft);
                        setEditingShelfQuoteId(null);
                      }}
                      className="min-h-[44px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      引用を保存する
                    </button>
                    <button
                      type="button"
                      data-testid={`shelf-mistake-quote-cancel-${r.id}`}
                      onClick={() => setEditingShelfQuoteId(null)}
                      className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      キャンセル
                    </button>
                    {!shelfQuoteDraft.trim() && (
                      <span className="text-[11px] font-bold text-rose-600">引用は空にできません</span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-1.5">
                  <div className="border border-indigo-200 bg-slate-50 rounded-xl px-3 py-2 text-[13px] leading-relaxed text-slate-700">
                    <RenderMarkdown text={r.quoteText} />
                  </div>
                  {onUpdateSelectedMistakeQuote && (
                    <button
                      type="button"
                      data-testid={`shelf-mistake-quote-edit-${r.id}`}
                      onClick={() => {
                        setEditingShelfQuoteId(r.id);
                        setShelfQuoteDraft(r.quoteText || '');
                      }}
                      className="min-h-[44px] mt-1.5 px-2 py-0.5 bg-white hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                      title="引用文を修正する"
                    >
                      <Pencil className="w-3 h-3" /> 引用を編集
                    </button>
                  )}
                </div>
              )}
              {isEditing ? (
                <div className="mt-2 space-y-2">
                  <textarea
                    value={shelfCommentDraft}
                    onChange={(e) => setShelfCommentDraft(e.target.value)}
                    placeholder="自分のコメント（任意）：どう間違えたか、正しい段落との違いなど"
                    rows={2}
                    className="w-full text-xs leading-relaxed border border-indigo-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-300"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-shelf-comment-save={r.id}
                      onClick={() => {
                        onUpdateSelectedMistakeComment?.(r.id, shelfCommentDraft);
                        setEditingShelfCommentId(null);
                      }}
                      className="min-h-[44px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      保存する
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingShelfCommentId(null)}
                      className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      キャンセル
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    {r.comment && r.comment.trim() ? (
                      <p className="text-xs text-slate-700 leading-relaxed break-words">
                        <span className="font-extrabold text-indigo-700">自分のコメント：</span>
                        {r.comment}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-500">コメントなし</p>
                    )}
                  </div>
                  {onUpdateSelectedMistakeComment && (
                    <button
                      type="button"
                      data-shelf-comment-edit={r.id}
                      onClick={() => {
                        setEditingShelfCommentId(r.id);
                        setShelfCommentDraft(r.comment || '');
                      }}
                      className="min-h-[44px] shrink-0 px-2 py-0.5 bg-white hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                      title="コメントを編集する"
                    >
                      <Pencil className="w-3 h-3" /> コメントを編集
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {imported.map((r) => (
          <MistakeRecordCard
            key={r.id}
            record={r}
            problem={p}
            isLinked
            onDelete={onDeleteMistakeRecord}
          />
        ))}
        {entry.memos.map((m) => renderMemoCard(m))}
          {entry.ownCount > 0 && onWriteStuckMemo && (
            <button type="button" data-stuck-add={p.id} onClick={() => onWriteStuckMemo(p, 'manual')} className="min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95">ミス記録を追加する</button>
          )}
        </section>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[9px] font-extrabold bg-slate-700 text-white px-1.5 py-0.1 rounded">問題文</span>
            <button
              type="button"
              data-shelf-open-explanation={p.id}
              onClick={() => onOpenProblem(p.id)}
              className="min-h-[44px] inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[10px] font-extrabold cursor-pointer active:scale-95"
            >
              解説を開く <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {fullProblemText && (
            <div className="mt-1.5 bg-white border border-slate-200 rounded-xl px-3 py-2 text-[13px] leading-relaxed text-slate-700">
              <RenderMarkdown text={fullProblemText} />
            </div>
          )}
        </div>
        <section data-testid={`shelf-pnotes-${p.id}`} className="rounded-xl border border-teal-200 bg-teal-50/40 px-3 py-3 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold bg-teal-700 text-white px-2 py-0.5 rounded">Museのミス記録</span>
              <span className="text-[10px] font-bold text-slate-500">{entry.museCount} 件</span>
              <span className="text-[10px] font-bold text-slate-500">君の記録とは別に、Museの視点で書いたもの</span>
            </div>
            {entry.museCount === 0 ? (
              <p className="text-[11px] font-bold text-slate-500">Museのミス記録はまだなし</p>
            ) : (
            <div className="space-y-2">
              {entry.museNotes.map((n) => (
                <div key={n.id} className="border border-teal-200 bg-white/80 rounded-xl px-3 py-2" data-testid={`shelf-pnote-${n.id}`}>
                  <div className="flex items-center gap-2 mb-1">
                    <AuthorBadge author={n.author} />
                    <span className="text-[10px] font-bold text-slate-500">
                      {new Date(n.createdAt).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                    </span>
                  </div>
                  <CollapsibleMarkdown text={n.body} className="text-[13px] leading-[1.85] text-slate-700" testIdPrefix={`shelf-pnote-body-${n.id}`} />
                  {hasExplanationAnchor(n) && onOpenExplanationAnchor && (
                    <button
                      type="button"
                      data-testid={`shelf-pnote-anchor-${n.id}`}
                      onClick={() => onOpenExplanationAnchor(p.id, n)}
                      className="min-h-[44px] mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-md text-[10px] font-extrabold cursor-pointer active:scale-95"
                    >
                      解説の該当箇所へ <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  {onDeleteMuseReply && (
                    <ReplyList
                      replies={museRepliesByTargetId?.[n.id] || []}
                      onDeleteReply={onDeleteMuseReply}
                      confirmDeleteId={pnoteConfirmDeleteId}
                      setConfirmDeleteId={setPnoteConfirmDeleteId}
                    />
                  )}
                  {onAddMuseReply && (
                    <div className="mt-1.5">
                      <ReplyBox targetType="problemNote" targetId={n.id} author={patrolWriter} onAddReply={onAddMuseReply} />
                    </div>
                  )}
                </div>
              ))}
            </div>
            )}
        </section>
        <div className="flex items-center gap-2 flex-wrap">
        {(onAddOwnReviewDirect || onRequestAddOwnReview) && (
          <div>
            <button
              type="button"
              data-shelf-own-review={p.id}
              data-testid={`shelf-own-review-${p.id}`}
              onClick={() => {
                if (onAddOwnReviewDirect) {
                  // ワンタップ登録: 理由はミス記録側の本人の文章を流用する
                  // （一番新しいメモ → 選択式ミス記録への一番新しいコメント → 実戦の「何を間違えたか」→ 問題名）
                  const memoText = [...entry.memos]
                    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
                    ?.text?.trim();
                  const selComment = [...(selectedByProblem.get(p.id) || [])]
                    .filter((r) => (r.comment || '').trim())
                    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
                    ?.comment?.trim();
                  const wrongText = [...imported]
                    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
                    ?.whatWrong?.trim();
                  onAddOwnReviewDirect(p, memoText || selComment || wrongText || p.title || 'ミス記録から登録');
                } else if (onRequestAddOwnReview) {
                  onRequestAddOwnReview(p);
                }
              }}
              disabled={ownReviewProblemIds?.has(p.id)}
              className="min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-teal-50 text-teal-700 border border-teal-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95 disabled:opacity-60 disabled:cursor-default"
            >
              {ownReviewProblemIds?.has(p.id) ? '復習リストに入ってる' : '復習に入れる'}
            </button>
          </div>
        )}
        </div>
      </div>
    );
  };

  const renderShelfRow = (entry: IntegratedEntry) => {
    const p = entry.problem;
    const b = entry.badges;
    const expanded = expandedShelfIds.has(p.id);
    // 行のタイトル（2026-11-27 本人指定、2026-12-22 拡張）: 外した一手が分かる文を優先する。
    // 自分で書いたミス記録（メモ）がある問題は一番新しいメモの文、
    // 無ければ解説から選んだミス記録への一番新しいコメント、
    // それも無ければ Muse のミス記録の1行目（外した一手の一般形）、
    // どれも無ければ今まで通り問題文の抜粋。
    const latestMemo = entry.memos[0];
    const titleComment = [...(selectedByProblem.get(p.id) || [])]
      .filter((r) => (r.comment || '').trim())
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]?.comment?.trim();
    const museHeadline = museMistakeHeadline(entry.museNotes[0]?.body);
    return (
      <div key={p.id}>
        <div className="flex items-start gap-2 py-3 px-1 rounded hover:bg-slate-50">
          <button
            type="button"
            data-shelf-toggle={p.id}
            onClick={() => toggleShelfExpanded(p.id)}
            className="min-h-[44px] flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="flex items-start gap-1.5">
              <div className="flex-1 min-w-0">
                {latestMemo ? (
                  <div
                    data-row-title-source="memo"
                    className="text-sm font-bold leading-relaxed text-slate-800 whitespace-pre-wrap break-words line-clamp-3"
                  >
                    {latestMemo.text}
                  </div>
                ) : titleComment ? (
                  <div
                    data-row-title-source="comment"
                    className="text-sm font-bold leading-relaxed text-slate-800 whitespace-pre-wrap break-words line-clamp-3"
                  >
                    {titleComment}
                  </div>
                ) : museHeadline ? (
                  <div
                    data-row-title-source="muse-headline"
                    className="text-sm font-bold leading-relaxed text-slate-800 whitespace-pre-wrap break-words line-clamp-3"
                  >
                    {renderBoldAndMathInline(museHeadline)}
                  </div>
                ) : (
                  <div data-row-title-source="excerpt" className="text-sm leading-relaxed text-slate-700">
                    {renderBoldAndMathInline(problemTextExcerpt(p))}
                  </div>
                )}
                <div className="flex items-center gap-1 mt-1 flex-wrap">
                  {p.university && (
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1 py-0.1 rounded">{p.university}</span>
                  )}
                  {parseProblemFields(p.field).slice(0, 2).map((t) => (
                    <span key={t} className="text-[10px] font-bold bg-blue-50 text-blue-600 px-1 py-0.1 rounded">{t}</span>
                  ))}
                  {entry.ownCount > 0 ? (
                    <span data-testid={`own-mistake-badge-${p.id}`} className="text-[10px] font-extrabold bg-indigo-600 text-white px-1.5 py-0.1 rounded">君のミス記録 {entry.ownCount} 件</span>
                  ) : (
                    <span data-testid={`own-mistake-none-badge-${p.id}`} className="text-[10px] font-extrabold bg-amber-600 text-white px-1.5 py-0.1 rounded">まだ君のミス記録なし</span>
                  )}
                  {b.importedCount > 0 && (
                    <span className="text-[10px] font-extrabold bg-rose-600 text-white px-1.5 py-0.1 rounded">うち本番ミス {b.importedCount} 件</span>
                  )}
                  {entry.museCount > 0 && (
                    <span data-testid={`muse-mistake-badge-${p.id}`} className="text-[10px] font-extrabold bg-teal-700 text-white px-1.5 py-0.1 rounded">Museのミス記録 {entry.museCount} 件</span>
                  )}
                  {p.isFavorite && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold bg-rose-50 text-rose-500 px-1 py-0.1 rounded">
                      <Heart className="w-2.5 h-2.5 fill-rose-400 text-rose-400" /> お気に入り
                    </span>
                  )}
                </div>
              </div>
              <ChevronDown
                className={`w-4 h-4 shrink-0 mt-0.5 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </div>
          </button>
        </div>
        {expanded && renderShelfDetail(entry)}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 統合リスト: 君の記録と Muse の記録を分け、問題ごとに1行で */}
      {integratedAll.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-3">
          <div className="flex items-center gap-1.5 px-1 pb-1">
            <Layers className="w-3.5 h-3.5 text-amber-500" />
            <span className="text-[11px] font-extrabold text-slate-500">
              ミス記録のある問題（{filteredIntegrated.length} / {integratedAll.length} 件・記録の新しい順）
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap px-1 pb-2" role="tablist" aria-label="ミス記録の絞り込み">
            {([
              ['all', `すべて ${recordCounts.all}問`],
              ['own-none', `まだ君のミス記録なし ${recordCounts.ownNone}問`],
              ['own', `君の記録あり ${recordCounts.own}問`],
              ['muse', `Museの記録あり ${recordCounts.muse}問`],
            ] as [MistakeRecordListFilter, string][]).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={recordFilter === key} data-testid={`mistake-record-filter-${key}`} onClick={() => setRecordFilter(key)} className={`min-h-[44px] px-3 py-1.5 rounded-full border text-[11px] font-extrabold cursor-pointer active:scale-95 ${recordFilter === key ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'}`}>{label}</button>
            ))}
          </div>
          <div className="divide-y divide-slate-100">
            {filteredIntegrated.map(renderShelfRow)}
          </div>
          {filteredIntegrated.length === 0 && (
            <div className="px-1 py-2 space-y-2" data-testid="mistake-record-filter-empty">
              <p className="text-[11px] text-slate-500">絞り込み条件に合う問題がありません。</p>
              <button type="button" onClick={() => setRecordFilter('all')} className="min-h-[44px] px-4 py-2 rounded-full bg-white border border-slate-300 text-xs font-extrabold text-slate-700 cursor-pointer active:scale-95">絞り込みを外して全部見る</button>
            </div>
          )}
        </div>
      )}

      {/* 棚の説明 */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-2">
        <h3 className="flex items-center gap-2 font-extrabold text-slate-900 text-sm">
          <Layers className="w-4.5 h-4.5 text-amber-500" />
          ミス記録
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          ここは<strong className="text-slate-900">君のミス記録と、Museのミス記録</strong>を分けて見る棚です（現在 <strong className="text-slate-900">{integratedAll.length} 件</strong>）。
          君が解説から選んだ記録・本番ミス記録・自分の言葉で書いた記録と、Museが独自の視点で書いた記録が、混ざらない形で問題ごとに並びます。
          Museの記録だけがある問題には、一覧で<strong className="text-slate-900">「まだ君のミス記録なし」</strong>と出ます。
          行をタップすると、君の記録とMuseの記録が別枠で開きます。コメントの編集や記録の削除もここでできます。
          アプリは詰まり具合の判定や点数付けをしません。分析は、下の作業箱から書き出して外部AIに渡して行います。
        </p>
        {integratedAll.length === 0 && (
          <p className="text-[11px] text-slate-500">
            まだ記録のある問題がありません。問題の解説でテキストを選んで「ミス記録にする」か、本番ミス記録を取り込むか、演習や問題から「ミス記録を書く」と、ここに並びます。Museが記録を書いた問題も、ここに並びます。
          </p>
        )}
      </div>

      {/* 作業箱（v281）: 書き出し・取り込み×2・判定を1箱にまとめて畳む */}
      <div className="space-y-2.5">
        <FoldBar
          label="外部AIとのやり取り（作業箱）"
          summary="材料の書き出し・分析フィードバックの取り込み・ミスりそう判定・本番ミス記録の取り込み"
          open={workOpen}
          onToggle={() => setWorkOpen((v) => !v)}
          testid="mistake-work-fold"
        />
        {workOpen && (
          <>
      {/* 材料の書き出し */}
      <div className="bg-white rounded-xl border border-indigo-200 shadow-2xs p-4 space-y-2.5">
        <h3 className="flex items-center gap-2 font-extrabold text-slate-900 text-sm">
          <FileOutput className="w-4.5 h-4.5 text-indigo-600" />
          外部AI分析の材料を書き出す
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          対象の問題について、問題文・選んだ段落（＋自分のコメント）・質問した内容・本番ミス記録をまとめ、
          「何を・どういう状況や条件で間違えるか」の分析指示とセットでコピーできます。外部AIに貼って使ってください。
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterUniversity}
            onChange={(e) => setFilterUniversity(e.target.value)}
            className="min-h-[44px] text-[11px] font-bold border border-slate-300 rounded-lg px-2 py-1.5 bg-white cursor-pointer"
          >
            <option value="">大学・出典：すべて</option>
            {shelfUniversities.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          {shelfFields.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {shelfFields.map((f) => {
                const active = filterFields.includes(f);
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => toggleField(f)}
                    className={`min-h-[44px] text-[10px] font-extrabold px-2 py-1 rounded-full border cursor-pointer active:scale-95 ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-500 border-slate-200 hover:bg-blue-50'
                    }`}
                  >
                    {f}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-slate-600">
            対象 {exportData.problemCount} 件・合計 {exportData.charCount.toLocaleString()} 文字
          </span>
          <button
            type="button"
            onClick={handleCopyExport}
            disabled={exportData.problemCount === 0}
            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
          >
            {exportCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {exportCopied ? 'コピーしました' : '指示文＋材料をコピー'}
          </button>
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            disabled={exportData.problemCount === 0}
            className="min-h-[44px] inline-flex items-center gap-1 px-2.5 py-2 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-600 border border-slate-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
          >
            {showPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            プレビュー
          </button>
        </div>
        {showPreview && exportData.problemCount > 0 && (
          <textarea
            readOnly
            value={exportData.text}
            rows={14}
            className="w-full text-[11px] leading-relaxed border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 focus:outline-none"
          />
        )}
      </div>

      {/* 分析フィードバックの取り込み */}
      <div data-feedback-section="" className="bg-white rounded-xl border border-violet-200 shadow-2xs p-4 space-y-2.5">
        <h3 className="flex items-center gap-2 font-extrabold text-slate-900 text-sm">
          <FileInput className="w-4.5 h-4.5 text-violet-600" />
          分析フィードバックの取り込み
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          上の材料を外部AIに渡すと、分析（第1部）と判定用パターン（第2部）が返ってきます。その全文をここに貼って取り込むと、
          パターンが保存され、下の「ミスりそう判定」に使えます。取り込むたびに前のパターンは置き換わり、古い判定は自動で無効になります。
        </p>
        <textarea
          data-feedback-import-text=""
          value={feedbackText}
          onChange={(e) => setFeedbackText(e.target.value)}
          placeholder={'外部AIの回答（分析＋判定用パターン）を全文貼り付け'}
          rows={7}
          className="w-full text-xs leading-relaxed border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-violet-300 focus:border-violet-300"
        />
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            data-feedback-import-button=""
            onClick={handleImportFeedback}
            disabled={!feedbackText.trim() || !onImportFeedback}
            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
          >
            <FileInput className="w-4 h-4" /> フィードバックを取り込む
          </button>
          {feedbackResult?.kind === 'ok' && (
            <span className="text-[11px] font-bold text-violet-700">パターンを {feedbackResult.count} 件取り込みました</span>
          )}
          {feedbackResult?.kind === 'analysis-only' && (
            <span className="text-[11px] font-bold text-slate-600">分析テキストだけを保存しました（パターンなし）</span>
          )}
        </div>
        {feedbackResult?.kind === 'no-patterns' && (
          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-relaxed space-y-1.5">
            <p>
              <strong>パターンが見つかりませんでした。</strong>
              判定用パターンのブロック（見出し＋「状況：」「条件：」「ミスの形：」）が読み取れなかったため、保存していません（今のパターンはそのまま残っています）。
              外部AIの回答に第2部が含まれているか確認してください。
            </p>
            {onImportAnalysisOnly && (
              <button
                type="button"
                data-feedback-import-analysis-only=""
                onClick={handleImportAnalysisOnly}
                className="min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
              >
                分析テキストだけ保存する（パターンは空になり、判定は無効化されます）
              </button>
            )}
          </div>
        )}
        {patternDoc && (
          <div className="border-t border-slate-100 pt-2.5 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold text-slate-600">
                現在のパターン（{patternDoc.patterns.length} 件）
              </span>
              <span className="text-[10px] text-slate-500">
                取り込み：{new Date(patternDoc.importedAt).toLocaleString('ja-JP')}
              </span>
              {patternDoc.analysisText && (
                <button
                  type="button"
                  onClick={() => setShowAnalysis((v) => !v)}
                  className="min-h-[44px] inline-flex items-center gap-1 px-2 py-1 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 rounded-lg text-[10px] font-extrabold cursor-pointer active:scale-95"
                >
                  {showAnalysis ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  分析テキストを{showAnalysis ? '閉じる' : '読む'}
                </button>
              )}
            </div>
            {patternDoc.patterns.length === 0 && (
              <p className="text-[11px] text-slate-500">パターンはありません（分析テキストだけの保存です）。判定には使えません。</p>
            )}
            <div className="space-y-1.5">
              {patternDoc.patterns.map((pt) => {
                return (
                  <div key={pt.id} data-pattern-row={pt.id} className="bg-violet-50/60 border border-violet-100 rounded-lg px-2.5 py-2">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-extrabold text-slate-800">{pt.situation}</div>
                        <div className="text-[11px] text-slate-500 leading-relaxed">
                          {pt.condition && <span>条件：{pt.condition}</span>}
                          {pt.condition && pt.mistakeForm && <span>／</span>}
                          {pt.mistakeForm && <span>ミスの形：{pt.mistakeForm}</span>}
                        </div>
                      </div>
                      {onDeletePattern && (
                        <button
                          type="button"
                          data-pattern-delete={pt.id}
                          onClick={() => {
                            void (async () => {
                              const ok = await confirmDialog({
                                title: 'ミスパターンを削除しますか？',
                                message: 'このパターンを削除します（判定は無効化されます）。',
                                confirmText: '削除する',
                                danger: true,
                              });
                              if (ok) onDeletePattern(pt.id);
                            })();
                          }}
                          className="min-h-[44px] shrink-0 inline-flex items-center gap-0.5 px-1.5 py-1 text-[10px] font-extrabold rounded cursor-pointer text-slate-500 hover:text-rose-500"
                          title="このパターンを削除する（判定は無効化されます）"
                        >
                          <Trash2 className="w-3 h-3" /> 削除
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {showAnalysis && patternDoc.analysisText && (
              <div
                data-feedback-analysis-text=""
                className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 max-h-72 overflow-y-auto"
              >
                {patternDoc.analysisText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ミスりそう判定（内部AI） */}
      <div data-judge-section="" className="bg-white rounded-xl border border-rose-200 shadow-2xs p-4 space-y-2.5">
        <h3 className="flex items-center gap-2 font-extrabold text-slate-900 text-sm">
          <Sparkles className="w-4.5 h-4.5 text-rose-600" />
          ミスりそう判定（内部AI）
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          取り込んだパターンと照らして、各問題に「君がミスる状況」が含まれているかをアプリ内AI（Gemini Decision・無料枠）が判定します。
          判定には問題文・読み始め・その問題の第6章ルールを送ります。いずれかのパターンが70%以上で「ミスりそう」です。
        </p>
        {!patternDoc || patternDoc.patterns.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            判定用パターンがまだありません。先に上の「分析フィードバックの取り込み」でパターンを取り込んでください。
          </p>
        ) : (
          <>
            {!hasDecisionApiKey && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-relaxed">
                AI精査のAPIキーが未設定です。問題詳細の「AI精査」でキーを保存すると判定できるようになります。
              </p>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <select
                data-judge-university=""
                value={judgeUniversity}
                onChange={(e) => setJudgeUniversity(e.target.value)}
                className="min-h-[44px] text-[11px] font-bold border border-slate-300 rounded-lg px-2 py-1.5 bg-white cursor-pointer"
              >
                <option value="">大学・出典：すべて</option>
                {judgeUniversities.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
              {judgeFieldOptions.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap">
                  {judgeFieldOptions.map((f) => {
                    const active = judgeFields.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => toggleJudgeField(f)}
                        className={`min-h-[44px] text-[10px] font-extrabold px-2 py-1 rounded-full border cursor-pointer active:scale-95 ${
                          active
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-slate-500 border-slate-200 hover:bg-rose-50'
                        }`}
                      >
                        {f}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-slate-600">
                対象 {judgeScopeProblems.length} 件・判定済み {judgeScopeProblems.length - judgeTargets.length} 件・未判定 {judgeTargets.length} 件
              </span>
              {!judgeRunning ? (
                <button
                  type="button"
                  data-judge-run=""
                  onClick={runJudgment}
                  disabled={!onSaveMistakeJudgment || judgeTargets.length === 0}
                  className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
                >
                  <Play className="w-4 h-4" />
                  {judgeScopeProblems.length - judgeTargets.length > 0 ? '続きを判定する' : '判定する'}
                </button>
              ) : (
                <button
                  type="button"
                  data-judge-stop=""
                  onClick={stopJudgment}
                  className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
                >
                  <Square className="w-4 h-4" /> 止める
                </button>
              )}
            </div>
            {(judgeRunning || judgeProgress) && judgeProgress && (
              <div data-judge-progress="" className="space-y-1">
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{
                      width: `${judgeProgress.total > 0 ? Math.round(((judgeProgress.already + judgeProgress.processed) / judgeProgress.total) * 100) : 100}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] font-bold text-slate-500">
                  進捗：{judgeProgress.already + judgeProgress.processed} / {judgeProgress.total} 件
                  {judgeRunning && '（判定中…）'}
                </p>
              </div>
            )}
            {judgeNote && <p className="text-[11px] font-bold text-slate-600 leading-relaxed">{judgeNote}</p>}
            {riskyEntries.length > 0 && (
              <div className="border-t border-slate-100 pt-2.5">
                <div className="flex items-center gap-1.5 px-1 pb-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                  <span className="text-[11px] font-extrabold text-slate-500">
                    ミスりそうな問題（{riskyEntries.length} 件・当たる確率の高い順）
                  </span>
                </div>
                <div data-risky-list="" className="divide-y divide-slate-100">
                  {riskyEntries.map(({ problem: p, judgment }) => {
                    const top = judgment.matches[0];
                    const topPattern = patternDoc.patterns.find((x) => x.id === top?.patternId);
                    return (
                      <div key={p.id} data-risky-row={p.id} className="flex items-center gap-2 py-2.5 px-1">
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] leading-relaxed text-slate-700">
                            {renderBoldAndMathInline(problemTextExcerpt(p))}
                          </div>
                          <div className="flex items-center gap-1 mt-1 flex-wrap">
                            {p.university && (
                              <span className="text-[9px] font-bold bg-slate-100 text-slate-500 px-1 py-0.1 rounded">{p.university}</span>
                            )}
                            {topPattern && (
                              <span className="text-[9px] font-extrabold bg-rose-600 text-white px-1.5 py-0.1 rounded">
                                {topPattern.situation} {Math.round((top?.probability ?? 0) * 100)}%
                              </span>
                            )}
                            {judgment.matches.length > 1 && (
                              <span className="text-[9px] font-bold bg-rose-50 text-rose-600 border border-rose-100 px-1 py-0.1 rounded">
                                他 {judgment.matches.length - 1} パターン
                              </span>
                            )}
                          </div>
                        </div>
                        {onWriteStuckMemo && (
                          <button
                            type="button"
                            data-risky-write-stuck={p.id}
                            onClick={() => onWriteStuckMemo(p, 'manual')}
                            className="min-h-[44px] shrink-0 px-2 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-[10px] font-extrabold cursor-pointer active:scale-95"
                          >
                            ミス記録を書く
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenProblem(p.id)}
                          className="min-h-[44px] shrink-0 inline-flex items-center gap-0.5 px-2 py-1.5 bg-blue-600 text-white rounded-md text-[10px] font-extrabold cursor-pointer active:scale-95"
                        >
                          開く <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* 本番ミス記録の取り込み */}
      <div className="bg-white rounded-xl border border-rose-200 shadow-2xs p-4 space-y-2.5">
        <h3 className="flex items-center gap-2 font-extrabold text-slate-900 text-sm">
          <Crosshair className="w-4.5 h-4.5 text-rose-600" />
          本番ミス記録の取り込み
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          模試・過去問で間違えた問題の振り返りをした AI に「指示文」を渡すと、会話の最後に決まった形式でミス記録を出してくれます。
          それをコピーしてここに貼ると取り込めます。取り込んだ記録は棚に並び、書き出し材料にも含まれます。
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleCopyInstruction}
            className="min-h-[44px] inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
          >
            {instructionCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {instructionCopied ? 'コピーしました' : '指示文をコピー'}
          </button>
          <span className="text-[10px] text-slate-500">あっちの AI との振り返り会話で、この指示文を一緒に送ってください</span>
        </div>
        <textarea
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder={'【ミス記録】\n問題：…\n出典：…\nミスの種類：…\n科目：…\n科目別分類：…\n間違えたこと：…\n本当は：…\n合図：…\n分野：…'}
          rows={7}
          className="w-full text-xs leading-relaxed border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-rose-300 focus:border-rose-300"
        />
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleImport}
            disabled={!importText.trim() || !onAddMistakeRecords}
            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95"
          >
            <ClipboardList className="w-4 h-4" /> 取り込む
          </button>
          {importSummary && (
            <span className="text-[11px] font-bold text-slate-600">
              {importSummary.added > 0 ? (
                <>
                  {importSummary.added} 件取り込みました（問題に紐づいたのは {importSummary.linked} 件
                  {importSummary.added - importSummary.linked > 0 && `、紐づかなかった ${importSummary.added - importSummary.linked} 件も記録として保存`}
                  ）
                </>
              ) : (
                '取り込める記録が見つかりませんでした'
              )}
              {importSummary.skipped > 0 && `／ 読み取れなかったブロック ${importSummary.skipped} 件`}
            </span>
          )}
        </div>
        {importSummary && importSummary.unlinkedTitles.length > 0 && (
          <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-lg px-2.5 py-2 leading-relaxed">
            <span className="font-extrabold text-slate-600">紐づかなかった記録：</span>
            {importSummary.unlinkedTitles.join('、')}
            <span className="block text-slate-500 mt-0.5">タイトル文字列のまま保存しています（棚・書き出しには、紐づいた問題の記録だけが含まれます）。</span>
          </div>
        )}
      </div>

          </>
        )}
      </div>

      {/* 本番ミス記録の一覧 */}
      {mistakeRecords.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-3">
          <div className="flex items-center gap-1.5 px-1 pb-1 flex-wrap">
            <ClipboardList className="w-3.5 h-3.5 text-rose-600" />
            <span className="text-[11px] font-extrabold text-slate-500">本番ミス記録（{mistakeRecords.length} 件・新しい順）</span>
            {kindCounts.map(([kind, count]) => (
              <span key={kind} className="text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-100 px-1.5 py-0.1 rounded">
                {MISTAKE_KIND_LABELS[kind]} {count}
              </span>
            ))}
            {droppedLayerCounts.map(([layer, count]) => (
              <span key={layer} className="text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100 px-1.5 py-0.1 rounded">
                落ちた層：{MISTAKE_DROPPED_LAYER_LABELS[layer]} {count}
              </span>
            ))}
            {subjectCategoryCounts.map(([category, count]) => (
              <span key={category} className="text-[9px] font-bold bg-teal-50 text-teal-700 border border-teal-100 px-1.5 py-0.1 rounded">
                {subjectMistakeCategoryDef(category)?.subject}・{subjectMistakeCategoryDef(category)?.label} {count}
              </span>
            ))}
          </div>
          <div className="divide-y divide-slate-100">
            {mistakeRecords.map((r) => (
              <MistakeRecordCard
                key={r.id}
                record={r}
                problem={r.problemId ? problemById.get(r.problemId) : undefined}
                onOpenProblem={onOpenProblem}
                onDelete={onDeleteMistakeRecord}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
