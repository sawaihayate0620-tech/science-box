/**
 * ノート提案の受信箱（v197〜、v210 で見やすさ刷新）。
 *
 * 経験則ノート画面の上部と、マイルール画面（ピン留め済みノートへの提案だけ）に
 * 同じ部品を置く。巡回のMuse等からの提案（muse_patrol.json の noteProposals）を
 * 差分つきで並べ、本人が「取り込む／却下／保留」を決める場所。
 * 取り込みは対象ノートの本文と関連問題の紐付け（v206〜）に反映し、
 * ID・タイトル・分野・ピン留め状態は保持する。
 *
 * v210: カード頭に1行サマリー、追加行等はノート本文と同じ見た目（RenderMarkdown）、
 * 理由は1行だけ見せてタップで開く、審査待ちは対象ノートごとにまとめる。
 * v223: 審査待ちも既定で全部畳む（頭のタイトル・種類・理由1行だけ。タップで開く、
 * 一覧上部に「全部閉じる」）。開いたカードの「取り込む／却下／保留」はカード最上部
 * （本文・差分の上）に置き、下までスクロールしなくても判断できる。浮くボタンは廃止。
 * 履歴は既定で隠し、「履歴を見る」で直近分だけ表示する（データは消さない）。
 * v225: 畳んだ状態の審査待ちカードにも「取り込む／却下／保留」を出し、開かなくても
 * タイトルと理由だけで判断できる。カードを開いている間は右下に「閉じる」浮きボタンを
 * 出し、長文の途中からでもその場で畳める（最後に開いたカードを閉じる）。
 * 取り込む／却下したら自動で畳む。取り込み・却下・行選択・差分/プレビュー・
 * 自動反映・データ形式は不変。
 * v234: 一括判断。受信箱上部に「全部取り込む」「全部却下」を置き、確認で件数と
 * 内訳（新規ノート・書き換え・行の追加・紐付け）を見せてから実行する。競合して
 * いる提案は一括では取り込まず未対応に残し、残った件数を表示する。同じノートへの
 * 複数提案は積み上げて反映し、保存はノートごとに最終形を1回だけ行う。
 * 一括取り込みの前には操作前スナップショットを取る（onBeforeBulkApply）。
 * v235: 種類・提案者の絞り込み。受信箱上部に種類ボタン（全部／新規ノート／
 * 書き換え／行の追加／紐付け、件数つき）と提案者ボタンを置き、審査待ち一覧と
 * 一括判断の対象は絞り込んだ分だけになる。確認画面にも「表示中のN件」と出す。
 * 履歴・1件判断・自動反映は不変。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GitPullRequest, Inbox, X } from 'lucide-react';
import type { CrossProblemNote, NoteBulletGroupLink } from '../types';
import type { MuseNoteProposal, MuseNoteProposalKind } from '../lib/musePatrol';
import { RenderMarkdown } from '../lib/math';
import {
  applyProposalToContent,
  applyRelatedProblemChanges,
  countProposalsByKind,
  filterProposals,
  findProposalTargetNote,
  listProposalProposers,
  isProposalConflicted,
  planBulkApplyProposals,
  previewProposalContent,
  proposalNewNoteContent,
  proposalNoteCommentIds,
  proposalSummaryLine,
  resolveNoteComments,
  buildProposalChangeRecord,
  buildProposalResolution,
  type BulkApplySelection,
  filterGroupLinkChanges,
} from '../lib/noteProposals';
import {
  appendNoteProposalChange,
  applyGroupProblemLinkChanges,
} from '../lib/noteAnnotations';
import { confirmDialog } from './ui/confirm-dialog';

export interface NoteProposalInboxProps {
  proposals: MuseNoteProposal[];
  notes: CrossProblemNote[];
  /** 紐付け先の問題タイトル表示用（v206〜）。無いIDは「見つからない問題」として取り込まない */
  problems?: { id: string; title: string }[];
  /** true の時、ピン留め済み（マイルール）ノートへの提案だけ出す */
  pinnedOnly?: boolean;
  /**
   * 既存ノートの更新と新規ノート作成をまとめて1回で保存する（v348〜）。
   * 保存できたかどうかを返し、保存できるまで提案を取り込み済みにしない。
   */
  onApplyProposalNotes: (
    updates: CrossProblemNote[],
    creations: {
      title: string;
      content: string;
      relatedProblemIds?: string[];
      bulletGroupLinks?: NoteBulletGroupLink[];
      recentProposalChanges?: CrossProblemNote['recentProposalChanges'];
    }[]
  ) => Promise<{ createdIds: string[]; saved: boolean }>;
  onSetProposalStatus: (
    proposalId: string,
    status: 'applied' | 'rejected',
    extra?: { appliedLines?: string[]; appliedNoteId?: string; appliedAutomatically?: boolean }
  ) => void;
  /** 一括取り込み（一括書換）の前に操作前スナップショットを取る。false なら中止（v234〜） */
  onBeforeBulkApply?: () => Promise<boolean>;
  /** ホーム「対応待ち」から来た合図（v365）。増えるたびに受信箱を開いて見える位置へ寄せる */
  openSignal?: number;
}

const KIND_LABEL: Record<MuseNoteProposal['kind'], string> = {
  'add-line': '行の追加',
  edit: '書き換え',
  'new-note': '新規ノート',
  link: '紐付け',
};

// 種類ボタンの並び（v235〜）。種類は型で固定の4種なのでボタンも固定で出す
const KIND_FILTERS: { kind: MuseNoteProposalKind | 'all'; label: string }[] = [
  { kind: 'all', label: '全部' },
  { kind: 'new-note', label: '新規ノート' },
  { kind: 'edit', label: '書き換え' },
  { kind: 'add-line', label: '行の追加' },
  { kind: 'link', label: '紐付け' },
];

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
}

export default function NoteProposalInbox({
  proposals,
  notes,
  problems = [],
  pinnedOnly = false,
  onApplyProposalNotes,
  onSetProposalStatus,
  onBeforeBulkApply,
  openSignal = 0,
}: NoteProposalInboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // ホーム「対応待ち」から来たら開いて、提案が見える位置へ寄せる（v365）
  useEffect(() => {
    if (!openSignal) return;
    setIsOpen(true);
    const t = window.setTimeout(() => {
      rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(t);
  }, [openSignal]);
  // カードの開閉（v223〜: 審査待ちも履歴も既定は全部畳む。頭タップで開く）
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  // 最後に開いたカード（v225〜: 右下の浮く「閉じる」が閉じる対象）
  const [lastExpandedId, setLastExpandedId] = useState<string | null>(null);
  // 履歴の表示（v223〜: 既定は隠す。「履歴を見る」で直近分だけ出す）
  const [showHistory, setShowHistory] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(10);
  // 理由の全文を開いている提案
  const [reasonOpenIds, setReasonOpenIds] = useState<Set<string>>(new Set());
  // 提案ID → 選択中の行インデックス集合
  const [selectedById, setSelectedById] = useState<Record<string, Set<number>>>({});
  // 提案ID → プレビュー表示中かどうか（未対応の提案だけ。既定は差分表示）
  const [previewById, setPreviewById] = useState<Record<string, boolean>>({});
  // 一括判断の実行中表示と結果（v234〜）。実行中は二重押しと個別判断を止める
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  // 種類・提案者の絞り込み（v235〜）。審査待ち一覧と一括判断だけに効く
  const [kindFilter, setKindFilter] = useState<MuseNoteProposalKind | 'all'>('all');
  const [proposerFilter, setProposerFilter] = useState<string | 'all'>('all');

  const visible = useMemo(() => {
    if (!pinnedOnly) return proposals;
    return proposals.filter((p) => {
      if (p.kind === 'new-note') return false;
      const target = findProposalTargetNote(p, notes);
      return target?.isPinned === true;
    });
  }, [proposals, notes, pinnedOnly]);

  const pending = useMemo(() => visible.filter((p) => p.status === 'pending'), [visible]);

  // 絞り込み（v235〜）。選んだ種類・提案者が未対応から消えたら「全部」として扱う
  const kindCounts = useMemo(() => countProposalsByKind(pending), [pending]);
  const proposers = useMemo(() => listProposalProposers(pending), [pending]);
  const effectiveKindFilter =
    kindFilter === 'all' ||
    (kindFilter === 'new-note' ? kindCounts.newNote
      : kindFilter === 'edit' ? kindCounts.edit
      : kindFilter === 'link' ? kindCounts.link
      : kindCounts.addLine) > 0
      ? kindFilter
      : 'all';
  const effectiveProposerFilter =
    proposerFilter === 'all' || proposers.some((x) => x.proposer === proposerFilter)
      ? proposerFilter
      : 'all';
  const isFiltered = effectiveKindFilter !== 'all' || effectiveProposerFilter !== 'all';
  const filteredPending = useMemo(
    () =>
      filterProposals(pending, {
        kind: effectiveKindFilter,
        proposer: effectiveProposerFilter,
      }),
    [pending, effectiveKindFilter, effectiveProposerFilter]
  );
  const history = useMemo(
    () =>
      visible
        .filter((p) => p.status !== 'pending')
        .sort((a, b) => ((a.statusUpdatedAt || '') < (b.statusUpdatedAt || '') ? 1 : -1)),
    [visible]
  );

  const targetNameOf = (p: MuseNoteProposal): string => {
    if (p.kind === 'new-note') return p.targetTitle;
    const target = findProposalTargetNote(p, notes);
    return target?.title || p.targetTitle || '（対象ノート不明）';
  };

  // 審査待ちを対象ノートごとにまとめる（初出順を保つ）
  const pendingGroups = useMemo(() => {
    const groups: { key: string; name: string; items: MuseNoteProposal[] }[] = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    for (const p of filteredPending) {
      const target = findProposalTargetNote(p, notes);
      const key =
        p.kind === 'new-note'
          ? `new:${p.targetTitle}`
          : target?.id || `title:${p.targetTitle}`;
      let group = byKey.get(key);
      if (!group) {
        group = { key, name: targetNameOf(p), items: [] };
        byKey.set(key, group);
        groups.push(group);
      }
      group.items.push(p);
    }
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredPending, notes]);

  const isExpanded = (p: MuseNoteProposal): boolean => expandedIds.has(p.id);

  const collapseCard = (p: MuseNoteProposal) => {
    setExpandedIds((prev) => {
      if (!prev.has(p.id)) return prev;
      const next = new Set(prev);
      next.delete(p.id);
      return next;
    });
    setLastExpandedId((prev) => (prev === p.id ? null : prev));
  };

  const toggleExpanded = (p: MuseNoteProposal) => {
    const willExpand = !expandedIds.has(p.id);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(p.id)) next.delete(p.id);
      else next.add(p.id);
      return next;
    });
    setLastExpandedId(willExpand ? p.id : null);
  };

  // 右下の浮く「閉じる」の対象: 最後に開いたカード（無ければ開いている先頭）
  const floatingCloseTarget =
    isOpen && expandedIds.size > 0
      ? visible.find((p) => p.id === lastExpandedId && expandedIds.has(p.id)) ??
        visible.find((p) => expandedIds.has(p.id)) ??
        null
      : null;

  const toggleReason = (id: string) => {
    setReasonOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const getSelected = (p: MuseNoteProposal): Set<number> => {
    const saved = selectedById[p.id];
    if (saved) return saved;
    return new Set(p.lines.map((_, i) => i));
  };

  const toggleLine = (p: MuseNoteProposal, idx: number) => {
    setSelectedById((prev) => {
      const next = new Set(prev[p.id] ?? p.lines.map((_, i) => i));
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return { ...prev, [p.id]: next };
    });
  };

  // 提案ID → 外した紐付け変更のキー集合（'add:<id>' / 'remove:<id>'）。既定は全部入れる
  const [uncheckedLinksById, setUncheckedLinksById] = useState<Record<string, Set<string>>>({});

  const problemTitleById = useMemo(
    () => new Map(problems.map((p) => [p.id, p.title])),
    [problems]
  );

  const toggleLink = (p: MuseNoteProposal, key: string) => {
    setUncheckedLinksById((prev) => {
      const next = new Set(prev[p.id] ?? []);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { ...prev, [p.id]: next };
    });
  };

  /** 選ばれていて、かつ実在する問題への紐付け変更だけを返す */
  const selectedLinkChanges = (p: MuseNoteProposal) => {
    const unchecked = uncheckedLinksById[p.id] ?? new Set<string>();
    const pick = (ids: string[] | undefined, kind: 'add' | 'remove') =>
      (ids || []).filter(
        (id) => problemTitleById.has(id) && !unchecked.has(`${kind}:${id}`)
      );
    const known = new Set(problemTitleById.keys());
    // グループ紐付けは行単位の選択は無く、実在する問題の分を全部入れる
    return {
      add: pick(p.addRelatedProblemIds, 'add'),
      remove: pick(p.removeRelatedProblemIds, 'remove'),
      addGroup: filterGroupLinkChanges(p.addGroupProblemLinks, known),
      removeGroup: filterGroupLinkChanges(p.removeGroupProblemLinks, known),
    };
  };

  const canApplyProposal = (p: MuseNoteProposal): boolean => {
    if (p.status !== 'pending') return false;
    if (isProposalConflicted(p, notes)) return false;
    const linkChanges = selectedLinkChanges(p);
    return (
      p.kind === 'new-note' ||
      getSelected(p).size > 0 ||
      linkChanges.add.length > 0 ||
      linkChanges.remove.length > 0 ||
      linkChanges.addGroup.length > 0 ||
      linkChanges.removeGroup.length > 0
    );
  };

  const handleApply = async (p: MuseNoteProposal) => {
    const selectedIdx = getSelected(p);
    const selectedLines = p.lines.filter((_, i) => selectedIdx.has(i));
    const linkChanges = selectedLinkChanges(p);
    if (p.kind === 'new-note') {
      const newContent = proposalNewNoteContent(p);
      const now = new Date().toISOString();
      const { createdIds, saved } = await onApplyProposalNotes([], [
        {
          title: p.targetTitle,
          content: newContent,
          relatedProblemIds: applyRelatedProblemChanges([], linkChanges.add, linkChanges.remove),
          bulletGroupLinks: applyGroupProblemLinkChanges(
            [],
            newContent,
            linkChanges.addGroup,
            linkChanges.removeGroup,
            { proposalId: p.id }
          ),
          recentProposalChanges: [buildProposalChangeRecord(p, selectedLines, now)],
        },
      ]);
      if (!saved) return;
      onSetProposalStatus(p.id, 'applied', {
        appliedLines: selectedLines,
        appliedNoteId: createdIds[0],
      });
      collapseCard(p);
      return;
    }
    const target = findProposalTargetNote(p, notes);
    if (!target) return;
    const nextContent = applyProposalToContent(p, target, selectedLines);
    if (nextContent == null) return;
    const now = new Date().toISOString();
    const { saved } = await onApplyProposalNotes([{
      ...target,
      content: nextContent,
      relatedProblemIds: applyRelatedProblemChanges(
        target.relatedProblemIds,
        linkChanges.add,
        linkChanges.remove
      ),
      bulletGroupLinks: applyGroupProblemLinkChanges(
        target.bulletGroupLinks,
        nextContent,
        linkChanges.addGroup,
        linkChanges.removeGroup,
        { proposalId: p.id }
      ),
      // コメント対応提案を取り込んだら、そのコメントを対応済みにする（v335〜）
      noteComments: resolveNoteComments(
        target.noteComments,
        proposalNoteCommentIds(p),
        now,
        buildProposalResolution(p, selectedLines, now)
      ),
      recentProposalChanges: appendNoteProposalChange(
        target.recentProposalChanges,
        buildProposalChangeRecord(p, selectedLines, now)
      ),
      updatedAt: now,
    }], []);
    if (!saved) return;
    onSetProposalStatus(p.id, 'applied', { appliedLines: selectedLines, appliedNoteId: target.id });
    collapseCard(p);
  };

  const handleReject = (p: MuseNoteProposal) => {
    onSetProposalStatus(p.id, 'rejected');
    collapseCard(p);
  };

  // ---- 一括判断（v234〜）----
  const bulkBreakdownText = (items: MuseNoteProposal[]): string => {
    const c = countProposalsByKind(items);
    const parts: string[] = [];
    if (c.newNote > 0) parts.push(`新規ノート${c.newNote}件`);
    if (c.edit > 0) parts.push(`書き換え${c.edit}件`);
    if (c.addLine > 0) parts.push(`行の追加${c.addLine}件`);
    if (c.link > 0) parts.push(`紐付け${c.link}件`);
    return parts.join('・');
  };

  const handleBulkApply = async () => {
    if (bulkBusy || filteredPending.length === 0) return;
    const targets = [...filteredPending];
    const newNoteTitles = targets
      .filter((p) => p.kind === 'new-note')
      .map((p) => `『${p.targetTitle}』`);
    const titleList =
      newNoteTitles.length > 0
        ? `\n作る新規ノート: ${newNoteTitles.slice(0, 15).join('、')}${
            newNoteTitles.length > 15 ? `、他${newNoteTitles.length - 15}件` : ''
          }`
        : '';
    const ok = await confirmDialog({
      title: isFiltered ? '表示中を取り込む' : '全部取り込む',
      message:
        `${isFiltered ? `表示中の${targets.length}件` : `未対応${targets.length}件`}を全部取り込みます。\n` +
        `内訳: ${bulkBreakdownText(targets)}${titleList}\n` +
        '競合している提案は取り込まず、未対応のまま残します。取り込んだ提案は履歴に移ります。',
      confirmText: `${targets.length}件取り込む`,
    });
    if (!ok) return;
    setBulkBusy(true);
    setBulkResult(null);
    try {
      // 一括書換の前に操作前スナップショット（失敗したら中止）
      if (onBeforeBulkApply && !(await onBeforeBulkApply())) {
        setBulkResult('自動バックアップに失敗したため、一括取り込みを中止しました。');
        return;
      }
      // 処理中表示を描画してから重い処理に入る
      await new Promise((r) => setTimeout(r, 30));
      const selections: Record<string, BulkApplySelection> = {};
      for (const p of targets) {
        const selectedIdx = getSelected(p);
        const linkChanges = selectedLinkChanges(p);
        selections[p.id] = {
          selectedLines: p.lines.filter((_, i) => selectedIdx.has(i)),
          addRelatedProblemIds: linkChanges.add,
          removeRelatedProblemIds: linkChanges.remove,
          addGroupProblemLinks: linkChanges.addGroup,
          removeGroupProblemLinks: linkChanges.removeGroup,
        };
      }
      const plan = planBulkApplyProposals(
        targets,
        notes,
        new Set(problems.map((pr) => pr.id)),
        selections
      );
      const now = new Date().toISOString();
      // 既存ノートの最終形と新規ノートをまとめて1回だけ保存し、
      // 保存できてから取り込み済みにする（v348〜）
      const creations = plan.applied
        .filter((item) => item.newNote)
        .map((item) => ({
          title: item.newNote!.title,
          content: item.newNote!.content,
          relatedProblemIds: item.newNote!.relatedProblemIds,
          bulletGroupLinks: item.newNote!.bulletGroupLinks,
          recentProposalChanges: item.newNote!.recentProposalChanges,
        }));
      const { createdIds, saved } = await onApplyProposalNotes(
        plan.noteUpdates.map((note) => ({ ...note, updatedAt: now })),
        creations
      );
      if (!saved) {
        setBulkResult('保存に失敗したため、取り込み済みにせず未対応のまま残しました。');
        return;
      }
      let createdIdx = 0;
      for (const item of plan.applied) {
        const appliedNoteId = item.newNote ? createdIds[createdIdx++] : item.targetNoteId ?? undefined;
        onSetProposalStatus(item.proposal.id, 'applied', {
          appliedLines: item.appliedLines,
          appliedNoteId,
        });
      }
      setExpandedIds(new Set());
      setLastExpandedId(null);
      const remaining: string[] = [];
      if (plan.conflicted.length > 0) remaining.push(`競合${plan.conflicted.length}件`);
      if (plan.skipped.length > 0) remaining.push(`入れるものが無い${plan.skipped.length}件`);
      setBulkResult(
        `${plan.applied.length}件取り込みました。` +
          (remaining.length > 0
            ? `${remaining.join('・')}は未対応のまま残っています。`
            : isFiltered
              ? '表示中は残っていません。'
              : '未対応は残っていません。')
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkReject = async () => {
    if (bulkBusy || filteredPending.length === 0) return;
    const targets = [...filteredPending];
    const ok = await confirmDialog({
      title: isFiltered ? '表示中を却下' : '全部却下',
      message:
        `${isFiltered ? `表示中の${targets.length}件` : `未対応${targets.length}件`}を全部却下します。\n` +
        `内訳: ${bulkBreakdownText(targets)}\n` +
        '却下した提案は履歴に移ります。ノート本文は変わりません。',
      confirmText: `${targets.length}件却下する`,
      danger: true,
    });
    if (!ok) return;
    setBulkBusy(true);
    setBulkResult(null);
    try {
      await new Promise((r) => setTimeout(r, 30));
      for (const p of targets) {
        onSetProposalStatus(p.id, 'rejected');
      }
      setExpandedIds(new Set());
      setLastExpandedId(null);
      setBulkResult(`${targets.length}件却下しました。`);
    } finally {
      setBulkBusy(false);
    }
  };

  const renderCard = (p: MuseNoteProposal) => {
    const isPending = p.status === 'pending';
    const expanded = isExpanded(p);
    const conflicted = isPending && isProposalConflicted(p, notes);
    const target = findProposalTargetNote(p, notes);
    const targetName = targetNameOf(p);
    const summary = proposalSummaryLine(p, targetName);
    const selected = getSelected(p);
    const canApply = canApplyProposal(p);
    // プレビュー（v199〜）: 今選んでいる行を反映した後の本文全文
    const showPreview = isPending && previewById[p.id] === true;
    const previewContent = showPreview
      ? previewProposalContent(p, target, p.lines.filter((_, i) => selected.has(i)))
      : null;
    const reasonOpen = reasonOpenIds.has(p.id);
    const reasonHasMore = p.reason.length > 40 || p.grounds.length > 0;
    return (
      <div
        key={p.id}
        data-proposal-id={p.id}
        data-testid={`note-proposal-${p.id}`}
        className="bg-white border border-slate-200 rounded-xl shadow-2xs scroll-mt-3"
      >
        {/* カードの頭: タップで開閉。サマリーで開かなくても中身が分かる */}
        <button
          type="button"
          data-testid={`note-proposal-header-${p.id}`}
          aria-expanded={expanded}
          onClick={() => toggleExpanded(p)}
          className="w-full text-left px-3.5 pt-3 pb-2 cursor-pointer"
        >
          <span className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/70">
              {KIND_LABEL[p.kind]}
            </span>
            {p.section && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                {p.section} へ
              </span>
            )}
            {!isPending && (
              <span
                data-testid={p.appliedAutomatically ? `note-proposal-auto-badge-${p.id}` : undefined}
                className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                  p.status === 'applied'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                {p.status === 'applied'
                  ? p.appliedAutomatically
                    ? '自動で反映済み'
                    : '反映済み'
                  : '却下済み'}
              </span>
            )}
            <span className="text-[11px] text-slate-500 ml-auto">
              {p.proposer}
              {p.createdAt ? ` ・ ${formatDate(p.createdAt)}` : ''}
            </span>
            <span className="text-slate-500 shrink-0">
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </span>
          <span
            data-testid={`note-proposal-summary-${p.id}`}
            className="block text-[15px] font-black text-slate-900 leading-snug"
          >
            {summary}
          </span>
        </button>

        <div className="px-3.5 pb-3">
          <button
            type="button"
            data-testid={`note-proposal-reason-${p.id}`}
            onClick={() => reasonHasMore && toggleReason(p.id)}
            className={`w-full text-left text-[13px] text-slate-600 leading-[1.8] ${reasonHasMore ? 'cursor-pointer' : 'cursor-default'}`}
          >
            <span className="font-bold text-slate-500">理由：</span>
            <span className={reasonOpen ? '' : 'line-clamp-1'}>{p.reason}</span>
            {reasonOpen && p.grounds.length > 0 && (
              <span className="block text-xs text-slate-500 mt-0.5">
                根拠：{p.grounds.join('、')}
              </span>
            )}
            {reasonHasMore && (
              <span className="block text-[11px] font-bold text-indigo-500 mt-0.5">
                {reasonOpen ? '理由を畳む' : '理由の続きと根拠を見る'}
              </span>
            )}
          </button>

          {isPending && (
            <div data-testid={`note-proposal-actions-${p.id}`} className="flex gap-2 mt-2.5">
              <button
                type="button"
                data-testid={`note-proposal-apply-${p.id}`}
                disabled={!canApply || bulkBusy}
                onClick={() => void handleApply(p)}
                className={`flex-1 px-3 py-2.5 rounded-lg text-sm font-extrabold transition-all ${
                  canApply
                    ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer active:scale-95'
                    : 'bg-slate-100 text-slate-500 cursor-not-allowed'
                }`}
              >
                取り込む
              </button>
              <button
                type="button"
                data-testid={`note-proposal-reject-${p.id}`}
                disabled={bulkBusy}
                onClick={() => handleReject(p)}
                className="flex-1 px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-sm font-extrabold hover:bg-slate-50 cursor-pointer"
              >
                却下
              </button>
              <button
                type="button"
                data-testid={`note-proposal-hold-${p.id}`}
                onClick={() => setIsOpen(false)}
                className="px-3 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-500 text-sm font-bold hover:bg-slate-50 cursor-pointer"
              >
                保留
              </button>
            </div>
          )}

          {expanded && (
            <div className="mt-2.5 space-y-2">
              {isPending && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid={`note-proposal-view-diff-${p.id}`}
                    onClick={() => setPreviewById((prev) => ({ ...prev, [p.id]: false }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer ${
                      !showPreview
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    差分
                  </button>
                  <button
                    type="button"
                    data-testid={`note-proposal-view-preview-${p.id}`}
                    onClick={() => setPreviewById((prev) => ({ ...prev, [p.id]: true }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer ${
                      showPreview
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    プレビュー
                  </button>
                </div>
              )}
              {showPreview ? (
                <div
                  data-testid={`note-proposal-preview-${p.id}`}
                  className="rounded-lg border border-indigo-100 bg-slate-50/60 px-3 py-2.5"
                >
                  <div className="text-[11px] font-extrabold text-indigo-600 mb-1.5">
                    反映後の本文プレビュー（選んだ行を入れた状態）
                  </div>
                  {conflicted && (
                    <p className="text-xs font-bold text-red-600 mb-1.5">
                      元の文が変わっているため、この提案はこのままでは反映できません。現在の本文を表示しています。
                    </p>
                  )}
                  {previewContent != null || target ? (
                    <RenderMarkdown
                      text={previewContent ?? target?.content ?? ''}
                      className="space-y-2 font-sans leading-[1.9] text-sm text-slate-800 w-full"
                    />
                  ) : (
                    <p className="text-[13px] text-slate-500">対象ノートが見つからないためプレビューできません</p>
                  )}
                </div>
              ) : (
              <>
              {p.kind === 'edit' && p.before && (
                <div className="rounded-lg bg-red-50/70 border border-red-100 px-3 py-2">
                  <div className="text-[11px] font-extrabold text-red-500 mb-1">修正前</div>
                  <RenderMarkdown
                    text={p.before}
                    className="space-y-1.5 font-sans leading-[1.9] text-sm text-slate-700 w-full"
                  />
                </div>
              )}
              {p.kind === 'link' ? (
                <p className="text-[13px] text-slate-500 px-1">
                  本文は変えません。関連問題の紐付けだけを変更します。
                </p>
              ) : p.kind === 'new-note' ? (
                <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 px-3 py-2">
                  <div className="text-[11px] font-extrabold text-emerald-600 mb-1">新しいノートの本文</div>
                  <RenderMarkdown
                    text={proposalNewNoteContent(p)}
                    className="space-y-1.5 font-sans leading-[1.9] text-sm text-slate-800 w-full"
                  />
                </div>
              ) : (
                <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 px-3 py-2">
                  <div className="text-[11px] font-extrabold text-emerald-600 mb-1">
                    {p.kind === 'edit' ? '修正後（入れる行を選べます）' : '追加する行（入れる行を選べます）'}
                  </div>
                  <div className="space-y-0.5">
                    {p.lines.map((line, i) => {
                      const checked = isPending
                        ? selected.has(i)
                        : (p.appliedLines ?? p.lines).includes(line);
                      return (
                        <label
                          key={i}
                          className={`flex items-start gap-2.5 text-sm leading-[1.9] rounded-lg px-1.5 py-1.5 min-h-11 ${
                            isPending ? 'cursor-pointer hover:bg-emerald-100/50' : ''
                          } ${checked ? 'text-slate-800' : 'text-slate-500 opacity-60'}`}
                        >
                          <input
                            type="checkbox"
                            data-testid={`note-proposal-line-${p.id}-${i}`}
                            checked={checked}
                            disabled={!isPending}
                            onChange={() => toggleLine(p, i)}
                            className="mt-1.5 shrink-0 w-5 h-5 accent-indigo-600"
                          />
                          <span className="flex-1 min-w-0">
                            <RenderMarkdown
                              text={line}
                              className="space-y-1 font-sans leading-[1.9] text-sm w-full"
                            />
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              </>
              )}
              {((p.addRelatedProblemIds || []).length > 0 ||
                (p.removeRelatedProblemIds || []).length > 0) && (
                <div
                  data-testid={`note-proposal-links-${p.id}`}
                  className="rounded-lg bg-indigo-50/70 border border-indigo-100 px-3 py-2"
                >
                  <div className="text-[11px] font-extrabold text-indigo-600 mb-1">
                    関連問題の紐付け（入れるものを選べます）
                  </div>
                  <div className="space-y-0.5">
                    {(p.addRelatedProblemIds || []).map((id) => {
                      const title = problemTitleById.get(id);
                      const key = `add:${id}`;
                      return (
                        <label
                          key={key}
                          className="flex items-start gap-2.5 text-sm text-slate-700 leading-[1.8] rounded-lg px-1.5 py-1.5 min-h-11 cursor-pointer hover:bg-indigo-100/50"
                        >
                          <input
                            type="checkbox"
                            data-testid={`note-proposal-link-add-${p.id}-${id}`}
                            checked={
                              !!title &&
                              (!isPending || !(uncheckedLinksById[p.id]?.has(key) ?? false))
                            }
                            disabled={!isPending || !title}
                            onChange={() => toggleLink(p, key)}
                            className="mt-1 shrink-0 w-5 h-5 accent-indigo-600"
                          />
                          <span className="whitespace-pre-wrap break-words">
                            {title
                              ? `＋ 追加：${title}`
                              : `＋ 追加：見つからない問題（${id}）— 取り込まれません`}
                          </span>
                        </label>
                      );
                    })}
                    {(p.removeRelatedProblemIds || []).map((id) => {
                      const title = problemTitleById.get(id);
                      const key = `remove:${id}`;
                      return (
                        <label
                          key={key}
                          className="flex items-start gap-2.5 text-sm text-slate-700 leading-[1.8] rounded-lg px-1.5 py-1.5 min-h-11 cursor-pointer hover:bg-indigo-100/50"
                        >
                          <input
                            type="checkbox"
                            data-testid={`note-proposal-link-remove-${p.id}-${id}`}
                            checked={
                              !!title &&
                              (!isPending || !(uncheckedLinksById[p.id]?.has(key) ?? false))
                            }
                            disabled={!isPending || !title}
                            onChange={() => toggleLink(p, key)}
                            className="mt-1 shrink-0 w-5 h-5 accent-indigo-600"
                          />
                          <span className="whitespace-pre-wrap break-words">
                            {title
                              ? `－ 外す：${title}`
                              : `－ 外す：見つからない問題（${id}）— 取り込まれません`}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              {((p.addGroupProblemLinks || []).length > 0 ||
                (p.removeGroupProblemLinks || []).length > 0) && (
                <div
                  data-testid={`note-proposal-group-links-${p.id}`}
                  className="rounded-lg bg-indigo-50/70 border border-indigo-100 px-3 py-2"
                >
                  <div className="text-[11px] font-extrabold text-indigo-600 mb-1">
                    箇条書きごとの問題紐付け
                  </div>
                  <div className="space-y-1 text-sm text-slate-700 leading-[1.8]">
                    {(p.addGroupProblemLinks || []).map((ch, i) => (
                      <p key={`gadd-${i}`} className="whitespace-pre-wrap break-words">
                        ＋ 「{ch.anchorText}」に{' '}
                        {ch.problemIds
                          .map((id) => problemTitleById.get(id) || `見つからない問題（${id}）`)
                          .join('、')}
                      </p>
                    ))}
                    {(p.removeGroupProblemLinks || []).map((ch, i) => (
                      <p key={`gremove-${i}`} className="whitespace-pre-wrap break-words">
                        － 「{ch.anchorText}」から{' '}
                        {ch.problemIds
                          .map((id) => problemTitleById.get(id) || `見つからない問題（${id}）`)
                          .join('、')}{' '}
                        を外す
                      </p>
                    ))}
                  </div>
                </div>
              )}
              {conflicted && !showPreview && (
                <p
                  data-testid={`note-proposal-conflict-${p.id}`}
                  className="text-[13px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
                >
                  {p.kind === 'link'
                    ? '対象ノートが見つからないのでそのまま入れられません'
                    : '元の文が変わっているのでそのまま入れられません'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={rootRef} data-testid="note-proposal-inbox" className="mb-3 scroll-mt-24">
      <button
        type="button"
        data-testid="note-proposal-inbox-toggle"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full bg-white border border-indigo-200/80 rounded-xl px-3.5 py-2.5 shadow-2xs flex items-center gap-2 cursor-pointer hover:bg-indigo-50/40 transition-colors"
      >
        <GitPullRequest className="w-4 h-4 text-indigo-600 shrink-0" />
        <span className="text-sm font-black text-slate-900">ノート提案</span>
        <span
          data-testid="note-proposal-pending-count"
          className={`text-[11px] px-2 py-0.5 rounded-full font-mono font-bold border ${
            pending.length > 0
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-slate-100 text-slate-500 border-slate-200'
          }`}
        >
          未対応 {pending.length}件
        </span>
        <span className="ml-auto text-slate-500">
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {isOpen && (
        <div className="mt-2 space-y-2.5">
          {pending.length > 0 && (
            <div
              data-testid="note-proposal-filter-bar"
              className="bg-white border border-indigo-200/80 rounded-xl px-3.5 py-2.5 shadow-2xs"
            >
              <div
                data-testid="note-proposal-kind-filter"
                className="flex gap-1.5 overflow-x-auto pb-1 -mb-1"
              >
                {KIND_FILTERS.map(({ kind, label }) => {
                  const count =
                    kind === 'all' ? kindCounts.total
                    : kind === 'new-note' ? kindCounts.newNote
                    : kind === 'edit' ? kindCounts.edit
                    : kind === 'link' ? kindCounts.link
                    : kindCounts.addLine;
                  const active = effectiveKindFilter === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      data-testid={`note-proposal-kind-filter-${kind}`}
                      aria-pressed={active}
                      disabled={bulkBusy}
                      onClick={() => setKindFilter(kind)}
                      className={`shrink-0 px-2.5 py-1 rounded-full border text-xs font-extrabold transition-all ${
                        active
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      {label} {count}
                    </button>
                  );
                })}
              </div>
              {proposers.length > 1 && (
                <div
                  data-testid="note-proposal-proposer-filter"
                  className="flex gap-1.5 overflow-x-auto pb-1 -mb-1 mt-1.5"
                >
                  <button
                    type="button"
                    data-testid="note-proposal-proposer-filter-all"
                    aria-pressed={effectiveProposerFilter === 'all'}
                    disabled={bulkBusy}
                    onClick={() => setProposerFilter('all')}
                    className={`shrink-0 px-2.5 py-1 rounded-full border text-xs font-extrabold transition-all ${
                      effectiveProposerFilter === 'all'
                        ? 'bg-slate-700 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    提案者：全部 {pending.length}
                  </button>
                  {proposers.map(({ proposer, count }) => {
                    const active = effectiveProposerFilter === proposer;
                    return (
                      <button
                        key={proposer}
                        type="button"
                        data-testid={`note-proposal-proposer-filter-${proposer}`}
                        aria-pressed={active}
                        disabled={bulkBusy}
                        onClick={() => setProposerFilter(proposer)}
                        className={`shrink-0 px-2.5 py-1 rounded-full border text-xs font-extrabold transition-all ${
                          active
                            ? 'bg-slate-700 border-slate-700 text-white'
                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        {proposer} {count}
                      </button>
                    );
                  })}
                </div>
              )}
              <div
                data-testid="note-proposal-bulk-bar"
                className="border-t border-indigo-100 mt-2 pt-2"
              >
              <div className="text-xs font-extrabold text-slate-500 mb-1.5">
                {isFiltered
                  ? `表示中の${filteredPending.length}件を一括判断（未対応は全部で${pending.length}件）`
                  : `未対応${pending.length}件を一括判断`}
                {pinnedOnly ? '（マイルールへの提案だけ）' : ''}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="note-proposal-bulk-apply"
                  disabled={bulkBusy || filteredPending.length === 0}
                  onClick={() => void handleBulkApply()}
                  className={`flex-1 px-3 py-2 rounded-lg text-sm font-extrabold transition-all ${
                    bulkBusy || filteredPending.length === 0
                      ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer active:scale-95'
                  }`}
                >
                  {bulkBusy ? '処理中…' : isFiltered ? '表示中を取り込む' : '全部取り込む'}
                </button>
                <button
                  type="button"
                  data-testid="note-proposal-bulk-reject"
                  disabled={bulkBusy || filteredPending.length === 0}
                  onClick={() => void handleBulkReject()}
                  className={`flex-1 px-3 py-2 rounded-lg border text-sm font-extrabold transition-all ${
                    bulkBusy || filteredPending.length === 0
                      ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                      : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  {bulkBusy ? '処理中…' : isFiltered ? '表示中を却下' : '全部却下'}
                </button>
              </div>
                <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                  競合している提案は一括では取り込まず、未対応のまま残します。
                </p>
              </div>
            </div>
          )}
          {bulkResult && (
            <div
              data-testid="note-proposal-bulk-result"
              className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-[13px] font-bold text-emerald-800"
            >
              {bulkResult}
            </div>
          )}
          {visible.length > 0 && expandedIds.size > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="note-proposal-collapse-all"
                onClick={() => { setExpandedIds(new Set()); setLastExpandedId(null); }}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-xs font-extrabold hover:bg-slate-50 cursor-pointer"
              >
                全部閉じる
              </button>
            </div>
          )}
          {visible.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl px-4 py-6 text-center">
              <Inbox className="w-6 h-6 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-500">提案はありません</p>
            </div>
          ) : (
            <>
              {pendingGroups.length > 1
                ? pendingGroups.map((group) => (
                    <div key={group.key} className="space-y-2.5">
                      <div
                        data-testid={`note-proposal-group-${group.key}`}
                        className="text-xs font-extrabold text-slate-500 px-1 pt-1"
                      >
                        『{group.name}』への提案 {group.items.length}件
                      </div>
                      {group.items.map(renderCard)}
                    </div>
                  ))
                : filteredPending.map(renderCard)}
              {pending.length === 0 && (
                <p className="text-xs font-bold text-slate-500 px-1">未対応の提案はありません</p>
              )}
              {pending.length > 0 && filteredPending.length === 0 && (
                <p
                  data-testid="note-proposal-filter-empty"
                  className="text-xs font-bold text-slate-500 px-1"
                >
                  絞り込みに合う未対応の提案はありません
                </p>
              )}
              {history.length > 0 && (
                <>
                  <button
                    type="button"
                    data-testid="note-proposal-history-toggle"
                    aria-expanded={showHistory}
                    onClick={() => setShowHistory((v) => !v)}
                    className="w-full text-left text-[11px] font-extrabold text-slate-500 px-1 pt-1 pb-0.5 cursor-pointer flex items-center gap-1"
                  >
                    履歴（{history.length}件）
                    {showHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span className="font-bold text-indigo-500">{showHistory ? '隠す' : '履歴を見る'}</span>
                  </button>
                  {showHistory && history.slice(0, historyLimit).map(renderCard)}
                  {showHistory && history.length > historyLimit && (
                    <button
                      type="button"
                      data-testid="note-proposal-history-more"
                      onClick={() => setHistoryLimit((v) => v + 10)}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-500 text-xs font-extrabold hover:bg-slate-50 cursor-pointer"
                    >
                      残り{history.length - historyLimit}件も表示
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}


      {floatingCloseTarget && (
        <button
          type="button"
          data-testid="note-proposal-floating-close"
          aria-label="開いている提案を閉じる"
          onClick={() => collapseCard(floatingCloseTarget)}
          className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-40 flex items-center gap-1.5 px-4 py-3 rounded-full bg-slate-900/95 text-white text-sm font-extrabold shadow-xl border border-slate-700 cursor-pointer active:scale-95 transition-all no-print"
        >
          <X className="w-4 h-4" />
          閉じる
        </button>
      )}
    </div>
  );
}
