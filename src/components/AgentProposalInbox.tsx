/**
 * エージェント提案の承認画面（v368〜）。
 *
 * agent_inbox.json に届いた提案（解説・ノート・講評・ミス記録・問題削除）を
 * 種類を問わず同じ形で並べ、本人が「承認して反映／やめる」を決める場所。
 * 反映そのものは App 側の既存経路（解説の取り込み計画・ノート提案の
 * 取り込み・講評/ミス記録の追加）で行い、ここは判断だけを担う。
 */
import React, { useState } from 'react';
import { Inbox, X } from 'lucide-react';
import {
  AGENT_PROPOSAL_KIND_LABELS,
  agentProposalOneLine,
  agentProposalTitle,
  type AgentProposal,
  type ProposalFigurePoint,
  type ProposalFigureRect,
} from '../lib/agentInbox';
import { smallUnitKindDef } from '../lib/smallUnits';
import { RenderMarkdown } from '../lib/math';
import {
  conflictPreview,
  conflictTitle,
  isProblemConflict,
  type SyncConflictItem,
} from '../lib/conflictShelter';

export interface AgentProposalInboxProps {
  open: boolean;
  /** 候補箱タブの中に埋め込む（モーダルにしない。v24） */
  embedded?: boolean;
  proposals: AgentProposal[];
  onApprove: (proposalId: string, adjustedFigure?: ProposalFigureRect | ProposalFigurePoint) => void;
  /** 種類ごと／全体のまとめて承認 */
  onApproveMany: (proposalIds: string[]) => void;
  /** 重複した解説を既存へ上書きする */
  onOverwrite: (proposalId: string) => void;
  /** 重複した解説を別問題として追加する */
  onApproveAsNew: (proposalId: string) => void;
  onReject: (proposalId: string) => void;
  onClose: () => void;
  /** ノート提案の承認待ちも残っている時、その場所への入口を出す */
  noteProposalCount?: number;
  onOpenNoteProposals?: () => void;
  /** 競合退避箱（v401）: 無い時はセクション自体を出さない */
  conflicts?: SyncConflictItem[];
  onRestoreConflict?: (conflictId: number) => void;
  onDiscardConflict?: (conflictId: number) => void;
}

function proposalPreview(p: AgentProposal): string {
  if (p.kind === 'explanation') return (p.markdown || '').slice(0, 4000);
  if (p.kind === 'note') {
    const np = p.noteProposal;
    if (!np) return '';
    const lines = np.kind === 'new-note' ? np.content || np.lines.join('\n') : np.lines.join('\n');
    return [np.before ? `置き換え前: ${np.before}` : '', lines].filter(Boolean).join('\n\n');
  }
  if (p.kind === 'problem-fix') {
    return [
      `修正する問題: ${p.problemTitle || p.problemId || ''}`,
      p.oldProblemText ? `修正前の問題文:\n\n${p.oldProblemText}` : '',
      p.newProblemText ? `修正後の問題文:\n\n${p.newProblemText}` : '',
      p.body || '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  if (p.kind === 'problem-meta') {
    return [
      `登録情報を直す問題: ${p.problemTitle || p.problemId || ''}`,
      p.source ? `出典 → ${p.source}` : '',
      p.folder ? `フォルダ → ${p.folder}` : '',
      p.tags && p.tags.length > 0 ? `分野 → ${p.tags.join('・')}` : '',
      p.body || '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  if (p.kind === 'small-unit') {
    return [
      `問題: ${p.problemTitle || p.problemId || ''}`,
      [p.unitSubject, p.unitKind ? smallUnitKindDef(p.unitKind)?.label : ''].filter(Boolean).join('・'),
      p.unitPrompt ? `問い: ${p.unitPrompt}` : '',
      p.unitAnswer ? `答え: ${p.unitAnswer}` : '',
      p.unitTrap ? `落とし方: ${p.unitTrap}` : '',
      p.figureRect ? '図の隠す場所の候補付き（承認前に下でずらせます）' : '',
      p.unitSubjectPayload?.procedure ? `手順: ${p.unitSubjectPayload.procedure}` : '',
      p.unitSubjectPayload?.verification ? `検算: ${p.unitSubjectPayload.verification}` : '',
      p.unitSubjectPayload?.axisTrap ? `軸・凡例の罠: ${p.unitSubjectPayload.axisTrap}` : '',
      p.readingStartPin ? '読み始めピンの候補付き（承認前に下でずらせます）' : '',
      p.unitRequiredPieces?.length ? `必須ピース: ${p.unitRequiredPieces.join('・')}` : '',
      p.unitGuidanceOrder ? `誘導の順序: (${p.unitGuidanceOrder})${p.unitConditionChange ? ` 条件変化: ${p.unitConditionChange}` : ''}` : '',
    ].filter(Boolean).join('\n\n');
  }
  if (p.kind === 'problem-delete') {
    return [
      `削除する問題: ${p.problemTitle || p.problemId || ''}`,
      p.keepProblemTitle
        ? `残す元問題: ${p.keepProblemTitle}（こちらは消えません）`
        : '',
      p.body || '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  return p.body || '';
}

export default function AgentProposalInbox({
  open,
  embedded = false,
  proposals,
  onApprove,
  onApproveMany,
  onOverwrite,
  onApproveAsNew,
  onReject,
  onClose,
  noteProposalCount = 0,
  onOpenNoteProposals,
  conflicts = [],
  onRestoreConflict,
  onDiscardConflict,
}: AgentProposalInboxProps) {
  // フックは開閉で数が変わらないよう、早期リターンより前に置く（v42）。
  // モーダル版は open が切り替わるため、後ろに置くと開いた瞬間に落ちる。
  const [rectDrafts, setRectDrafts] = useState<Record<string, ProposalFigureRect>>({});
  const [pinDrafts, setPinDrafts] = useState<Record<string, ProposalFigurePoint>>({});
  if (!open) return null;
  // 取り込めない（error）提案は判断できる提案の後ろへ回す（v48）。
  // 先頭で詰まると、承認・却下できる候補の判断が止まるため。
  const waiting = proposals
    .filter((p) => p.status === 'pending' || p.status === 'duplicate' || p.status === 'error')
    .sort((a, b) => Number(a.status === 'error') - Number(b.status === 'error'));
  const errorCount = waiting.filter((p) => p.status === 'error').length;
  // まとめて承認の対象は承認待ち＋重複確認待ち（エラーは除く）。
  // 重複した解説は「既存を上書き」として承認される。
  const approvable = waiting.filter((p) => p.status === 'pending' || p.status === 'duplicate');
  const approvableByKind = approvable.reduce<Record<string, string[]>>((acc, p) => {
    (acc[p.kind] = acc[p.kind] || []).push(p.id);
    return acc;
  }, {});
  const rectFor = (p: AgentProposal) => rectDrafts[p.id] || p.figureRect;
  const pinFor = (p: AgentProposal) => pinDrafts[p.id] || p.readingStartPin;
  const nudgePin = (p: AgentProposal, dx: number, dy: number) => {
    const cur = pinFor(p);
    if (!cur) return;
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    setPinDrafts((prev) => ({ ...prev, [p.id]: { x: clamp(cur.x + dx), y: clamp(cur.y + dy) } }));
  };
  const nudgeRect = (p: AgentProposal, dx: number, dy: number, dw = 0, dh = 0) => {
    const cur = rectFor(p);
    if (!cur) return;
    const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
    const w = clamp(cur.w + dw, 0.02, 1);
    const h = clamp(cur.h + dh, 0.02, 1);
    setRectDrafts((prev) => ({
      ...prev,
      [p.id]: { x: clamp(cur.x + dx, 0, 1 - w), y: clamp(cur.y + dy, 0, 1 - h), w, h },
    }));
  };
  return (
    <div
      className={embedded ? '' : 'fixed inset-0 z-[120] bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4'}
      role={embedded ? undefined : 'dialog'}
      aria-label="候補箱"
      data-testid="agent-proposal-inbox"
      onClick={embedded ? undefined : onClose}
    >
      <div
        className={embedded ? 'w-full bg-white rounded-3xl border border-slate-200 shadow-sm' : 'w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-xl'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-center gap-2 z-10">
          <Inbox className="w-5 h-5 text-amber-600" />
          <h3 className="flex-1 text-base font-extrabold text-slate-800">
            候補箱（承認待ち {waiting.length - errorCount}件{errorCount > 0 ? `・取り込めない ${errorCount}件は後ろ` : ''}）
          </h3>
          {!embedded && (
          <button
            type="button"
            aria-label="閉じる"
            data-testid="agent-proposal-close"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] grid place-items-center rounded-full hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-500" />
          </button>
          )}
        </div>
        <div className="px-5 pt-3">
          <p className="text-xs font-bold text-slate-500" data-testid="agent-proposal-promise">
            入口：承認待ち {waiting.length}件。承認するまで本登録しない。却下した提案は指紋だけ残して、同じ内容は再提案しない。
            {proposals.some((p) => p.status === 'rejected')
              ? `（却下済み ${proposals.filter((p) => p.status === 'rejected').length}件は再提案を止めている）` : ''}
          </p>
        </div>
        <div className="px-5 py-4 space-y-3">
          {approvable.length >= 2 && (
            <details className="border border-amber-300 bg-amber-100/70 rounded-2xl px-4 py-3" data-testid="agent-proposal-bulk-fold">
              <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-extrabold text-amber-900">補助：まとめて承認（中身を見てから）</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="agent-proposal-approve-all"
                  onClick={() => onApproveMany(approvable.map((p) => p.id))}
                  className="min-h-[44px] px-4 py-2.5 rounded-full bg-amber-600 text-white text-sm font-extrabold shadow-2xs hover:bg-amber-700 active:scale-[0.98] cursor-pointer"
                >
                  全部まとめて承認（{approvable.length}件）
                </button>
                {Object.entries(approvableByKind)
                  .filter(([, ids]) => ids.length >= 2)
                  .map(([kind, ids]) => (
                    <button
                      key={kind}
                      type="button"
                      data-testid={`agent-proposal-approve-kind-${kind}`}
                      onClick={() => onApproveMany(ids)}
                      className="min-h-[44px] px-4 py-2.5 rounded-full bg-white border border-amber-300 text-amber-800 text-sm font-extrabold hover:bg-amber-50 active:scale-[0.98] cursor-pointer"
                    >
                      {AGENT_PROPOSAL_KIND_LABELS[kind as keyof typeof AGENT_PROPOSAL_KIND_LABELS]}だけ（{ids.length}件）
                    </button>
                  ))}
              </div>
              <p className="mt-1.5 text-xs font-bold text-amber-800">
                重複した解説は既存を上書きします。1件ずつ中身を見て決めることもできます。
              </p>
            </details>
          )}
          {waiting.length === 0 && (
            <div className="space-y-3" data-testid="agent-proposal-empty">
              <p className="text-sm font-bold text-slate-500">
                承認待ちの提案はありません。問題を解いてミスを残すと、巡回がここへ提案する。
              </p>
              <button
                type="button"
                data-testid="agent-proposal-empty-to-today"
                onClick={onClose}
                className="min-h-[44px] w-full rounded-full bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800 active:scale-[0.98] cursor-pointer"
              >
                今日のおすすめ問題へ
              </button>
            </div>
          )}
          {waiting.map((p) => (
            <article
              key={p.id}
              data-testid={`agent-proposal-${p.id}`}
              className="border border-amber-200 bg-amber-50/60 rounded-2xl px-4 py-3.5"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-black">
                  {AGENT_PROPOSAL_KIND_LABELS[p.kind]}
                </span>
                {p.status === 'duplicate' && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-black">
                    重複の確認待ち
                  </span>
                )}
                {p.status === 'error' && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-black">
                    取り込めません
                  </span>
                )}
                <span className="text-xs font-bold text-slate-500">{p.proposer}</span>
              </div>
              <h4 data-testid={`agent-proposal-oneline-${p.id}`}
                className="mt-1.5 text-base font-extrabold text-slate-800 break-words">
                {agentProposalOneLine(p) || agentProposalTitle(p)}
              </h4>
              {/* 根拠が無い提案も「無い」と分かる形で出す（v42）。無いまま承認させない */}
              <p className="mt-0.5 text-xs font-bold text-slate-500 break-words" data-testid={`agent-proposal-source-${p.id}`}>
                根拠：{[p.problemTitle, p.sourceSubquestionLabel && `小問${p.sourceSubquestionLabel}`, p.sourceMistakeId && 'ミス記録'].filter(Boolean).join('／') || '未記載（中身を見て判断）'}
              </p>
              {/* 巡回提案の理由は1行だけ前面に出す（v31）。全文は中身を見る側に残る */}
              <p className="mt-0.5 text-sm font-bold text-slate-600 truncate" data-testid={`agent-proposal-reason-${p.id}`}
                title={p.reason || p.noteProposal?.reason || ''}>
                理由：{(p.reason || p.noteProposal?.reason || '未記載（中身を見て判断）').replace(/\s+/g, ' ')}
              </p>
              {p.status === 'duplicate' && (
                <p className="mt-1 text-sm font-bold text-rose-700">
                  同じ問題文の問題が既にあります{p.duplicateTitle ? `（${p.duplicateTitle}）` : ''}。
                </p>
              )}
              {p.kind === 'problem-fix' && p.status === 'pending' && (
                <p className="mt-1 text-sm font-bold text-rose-700">
                  承認するとこの問題の問題文と解説が差し替わります。記録や習得状況はそのまま残ります。やめれば何も起きません。
                </p>
              )}
              {p.kind === 'problem-meta' && p.status === 'pending' && (
                <p className="mt-1 text-sm font-bold text-slate-700">
                  承認すると出典・フォルダ・分野だけが書き換わります。問題文・解説・記録はそのままです。
                </p>
              )}
              {p.kind === 'problem-delete' && p.status === 'pending' && (
                <p className="mt-1 text-sm font-bold text-rose-700">
                  承認するとこの問題だけが削除されます。
                  {p.keepProblemTitle
                    ? `元問題「${p.keepProblemTitle}」は残ります。`
                    : ''}
                  やめれば何も起きません。
                </p>
              )}
              {(p.status === 'error' || p.status === 'pending') && p.errorReason && (
                <p className="mt-1 text-sm font-bold text-rose-700">{p.errorReason}</p>
              )}
              {p.status === 'error' && (
                <p className="mt-1 text-xs font-bold text-slate-600" data-testid={`agent-proposal-error-next-${p.id}`}>
                  この形では取り込めません。「やめる」で閉じてください。直した提案は巡回が新しく出し直します（同じ内容の再提案だけ止まります）。
                </p>
              )}
              <details className="mt-2" open data-testid={`agent-proposal-preview-${p.id}`}>
                <summary className="flex min-h-[44px] items-center text-sm font-extrabold text-indigo-700 cursor-pointer">
                  中身（承認前に確認）
                </summary>
                <div className="mt-2 bg-white border border-slate-200 rounded-xl px-3 py-2 max-h-80 overflow-y-auto text-sm">
                  {(p.reason || p.noteProposal?.reason) && (
                    <p className="mb-2 text-sm font-bold text-slate-600 break-words">理由：{p.reason || p.noteProposal?.reason}</p>
                  )}
                  <RenderMarkdown text={proposalPreview(p)} />
                </div>
              </details>
              <div className="mt-3 flex flex-wrap gap-2">
                {p.status === 'pending' && (
                  <button
                    type="button"
                    data-testid={`agent-proposal-approve-${p.id}`}
                    onClick={() => onApprove(p.id, p.kind === 'small-unit' ? (pinFor(p) || rectFor(p)) : undefined)}
                    className="flex-1 min-w-[140px] min-h-[44px] px-4 py-2.5 rounded-full bg-amber-600 text-white text-sm font-extrabold shadow-2xs hover:bg-amber-700 active:scale-[0.98] cursor-pointer"
                  >
                    {p.kind === 'problem-delete' ? '承認して削除' : p.kind === 'problem-fix' ? '承認して修正' : p.kind === 'problem-meta' ? '承認して登録' : p.kind === 'small-unit' ? '承認して本登録' : '承認して反映'}
                  </button>
                )}
                {p.status === 'duplicate' && (
                  <>
                    <button
                      type="button"
                      data-testid={`agent-proposal-overwrite-${p.id}`}
                      onClick={() => onOverwrite(p.id)}
                      className="flex-1 min-w-[140px] min-h-[44px] px-4 py-2.5 rounded-full bg-amber-600 text-white text-sm font-extrabold shadow-2xs hover:bg-amber-700 active:scale-[0.98] cursor-pointer"
                    >
                      既存を上書き
                    </button>
                    <button
                      type="button"
                      data-testid={`agent-proposal-asnew-${p.id}`}
                      onClick={() => onApproveAsNew(p.id)}
                      className="flex-1 min-w-[140px] min-h-[44px] px-4 py-2.5 rounded-full bg-white border border-amber-300 text-amber-800 text-sm font-extrabold hover:bg-amber-50 active:scale-[0.98] cursor-pointer"
                    >
                      別問題として追加
                    </button>
                  </>
                )}
                <button
                  type="button"
                  data-testid={`agent-proposal-reject-${p.id}`}
                  onClick={() => onReject(p.id)}
                  className="flex-1 min-w-[110px] min-h-[44px] px-4 py-2.5 rounded-full bg-white border border-slate-300 text-slate-600 text-sm font-extrabold hover:bg-slate-50 active:scale-[0.98] cursor-pointer"
                >
                  やめる
                </button>
              </div>
              {p.kind === 'small-unit' && p.status === 'pending' && rectFor(p) && (
                <details className="mt-3 rounded-xl border border-amber-200 bg-white px-3 py-2" data-testid={`agent-proposal-rect-${p.id}`}>
                  <summary className="flex min-h-[44px] cursor-pointer items-center text-xs font-extrabold text-slate-700">補助：隠す場所をずらす</summary>
                  <div className="relative mt-2 h-24 rounded-lg bg-slate-100 overflow-hidden">
                    <div
                      className="absolute rounded bg-amber-400/70 border-2 border-amber-600"
                      style={{
                        left: `${rectFor(p)!.x * 100}%`, top: `${rectFor(p)!.y * 100}%`,
                        width: `${rectFor(p)!.w * 100}%`, height: `${rectFor(p)!.h * 100}%`,
                      }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {([['←', -0.02, 0], ['→', 0.02, 0], ['↑', 0, -0.02], ['↓', 0, 0.02]] as const).map(([label, dx, dy]) => (
                      <button key={label} type="button" onClick={() => nudgeRect(p, dx, dy)}
                        className="min-w-[44px] min-h-[44px] px-3 py-2 rounded-full bg-white border border-slate-300 text-sm font-extrabold cursor-pointer">{label}</button>
                    ))}
                    <button type="button" onClick={() => nudgeRect(p, 0, 0, 0.02, 0.02)}
                      className="min-h-[44px] px-3.5 py-2 rounded-full bg-white border border-slate-300 text-xs font-extrabold cursor-pointer">広げる</button>
                    <button type="button" onClick={() => nudgeRect(p, 0, 0, -0.02, -0.02)}
                      className="min-h-[44px] px-3.5 py-2 rounded-full bg-white border border-slate-300 text-xs font-extrabold cursor-pointer">狭める</button>
                  </div>
                </details>
              )}
              {p.kind === 'small-unit' && p.status === 'pending' && pinFor(p) && (
                <details className="mt-3 rounded-xl border border-amber-200 bg-white px-3 py-2" data-testid={`agent-proposal-pin-${p.id}`}>
                  <summary className="flex min-h-[44px] cursor-pointer items-center text-xs font-extrabold text-slate-700">補助：読み始めピンをずらす</summary>
                  <div className="relative mt-2 h-24 rounded-lg bg-slate-100 overflow-hidden">
                    <span className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-rose-500 text-xs font-black text-white shadow"
                      style={{ left: `${pinFor(p)!.x * 100}%`, top: `${pinFor(p)!.y * 100}%` }}>始</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {([['←', -0.02, 0], ['→', 0.02, 0], ['↑', 0, -0.02], ['↓', 0, 0.02]] as const).map(([label, dx, dy]) => (
                      <button key={label} type="button" onClick={() => nudgePin(p, dx, dy)}
                        className="min-w-[44px] min-h-[44px] px-3 py-2 rounded-full bg-white border border-slate-300 text-sm font-extrabold cursor-pointer">{label}</button>
                    ))}
                  </div>
                </details>
              )}
            </article>
          ))}
          {conflicts.length > 0 && (
            <section data-testid="conflict-shelter" className="space-y-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-800">
                  競合した編集 {conflicts.length}件
                </h4>
                <p className="mt-0.5 text-xs font-bold text-slate-500">
                  両方の端末で同じ問題を編集したため、片方が退避されています。消えてはいません。
                </p>
              </div>
              {conflicts.map((c) => (
                <article
                  key={c.id}
                  data-testid={`conflict-${c.id}`}
                  className="border border-slate-300 bg-slate-50 rounded-2xl px-4 py-3.5"
                >
                  <h5 className="text-base font-extrabold text-slate-800 break-words">
                    {conflictTitle(c)}
                  </h5>
                  <p className="mt-0.5 text-xs font-bold text-slate-500">
                    競合した日時: {new Date(c.created_at).toLocaleString('ja-JP')}
                  </p>
                  <details className="mt-2">
                    <summary className="flex min-h-[44px] items-center text-sm font-extrabold text-indigo-700 cursor-pointer">
                      中身を見る
                    </summary>
                    <div className="mt-2 bg-white border border-slate-200 rounded-xl px-3 py-2 max-h-80 overflow-y-auto text-sm">
                      <RenderMarkdown text={conflictPreview(c)} />
                    </div>
                  </details>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {isProblemConflict(c) && (
                    <button
                      type="button"
                      data-testid={`conflict-restore-${c.id}`}
                      onClick={() => onRestoreConflict?.(c.id)}
                      className="min-h-[44px] px-4 py-2.5 rounded-full bg-slate-700 text-white text-sm font-extrabold shadow-2xs hover:bg-slate-800 active:scale-[0.98] cursor-pointer"
                    >
                      この編集に戻す
                    </button>
                    )}
                    <button
                      type="button"
                      data-testid={`conflict-discard-${c.id}`}
                      onClick={() => onDiscardConflict?.(c.id)}
                      className="min-h-[44px] px-4 py-2.5 rounded-full bg-white border border-slate-300 text-slate-600 text-sm font-extrabold hover:bg-slate-50 active:scale-[0.98] cursor-pointer"
                    >
                      捨てる
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}
          {noteProposalCount > 0 && onOpenNoteProposals && (
            <button
              type="button"
              data-testid="agent-proposal-open-note-proposals"
              onClick={onOpenNoteProposals}
              className="min-h-[44px] w-full px-4 py-3 rounded-2xl bg-white border border-amber-300 text-amber-800 text-sm font-extrabold hover:bg-amber-50 active:scale-[0.99] cursor-pointer"
            >
              ノート提案の承認待ち {noteProposalCount}件も見る
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
