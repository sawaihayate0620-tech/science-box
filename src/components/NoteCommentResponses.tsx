/**
 * 「コメントへの対応」欄（v349〜）。
 * 「このノートへのコメント」のすぐ下に出し、対応済みの質問が消えずに
 * 読める形で残るようにする（本人指摘「なんで質問とかが無くなってるの？」）。
 * - 対応記録のあるコメント（全体・本文箇所の両方）
 * - 記録が残っていない対応済みコメント（質問だけは必ず見せる）
 * - コメントに紐づかないノートへの変更（recentProposalChanges）
 * 新しい順、最初は4件、「もっと見る」で広げる。押すと実際の変更が見える。
 */
import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react';
import type { CrossProblemNote } from '../types';

interface NoteCommentResponsesProps {
  note: CrossProblemNote;
  problems?: { id: string; title: string }[];
  testIdPrefix: string;
}

interface ResponseEntry {
  key: string;
  at: string;
  /** 質問の文（変更だけの時は空） */
  question: string;
  quoteText?: string;
  reopened: boolean;
  proposer: string;
  summary: string;
  reason: string;
  changedLines?: string[];
  changedLineCount?: number;
  linkChanges?: { anchorText: string; problemIds: string[] }[];
  isChangeOnly: boolean;
}

const INITIAL_LIMIT = 4;

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
}

export function buildResponseEntries(note: CrossProblemNote): ResponseEntry[] {
  const entries: ResponseEntry[] = [];
  const tiedProposalIds = new Set<string>();
  for (const c of note.noteComments || []) {
    if (c.deletedAt) continue;
    if (c.resolution) {
      if (c.resolution.proposalId) tiedProposalIds.add(c.resolution.proposalId);
      entries.push({
        key: `comment-${c.id}`,
        at: c.resolution.at,
        question: c.text,
        quoteText: c.scope === 'note' ? undefined : c.quoteText,
        reopened: c.status === 'open',
        proposer: c.resolution.manual ? '' : c.resolution.proposer,
        summary: c.resolution.manual
          ? '自分で対応済みにした'
          : c.resolution.summary || '対応した',
        reason: c.resolution.reason,
        changedLines: c.resolution.changedLines,
        changedLineCount: c.resolution.changedLineCount,
        linkChanges: c.resolution.linkChanges,
        isChangeOnly: false,
      });
    } else if (c.status === 'resolved') {
      // 記録が残っていない対応済みでも、質問自体は消さずに見せる
      entries.push({
        key: `comment-${c.id}`,
        at: c.updatedAt || c.createdAt,
        question: c.text,
        quoteText: c.scope === 'note' ? undefined : c.quoteText,
        reopened: false,
        proposer: '',
        summary: '対応済み（対応の記録は残っていない）',
        reason: '',
        isChangeOnly: false,
      });
    }
  }
  for (const r of note.recentProposalChanges || []) {
    if (tiedProposalIds.has(r.proposalId)) continue;
    entries.push({
      key: `change-${r.proposalId}`,
      at: r.at,
      question: '',
      reopened: false,
      proposer: r.proposer,
      summary: r.summary || 'このノートへの変更',
      reason: r.reason,
      changedLines: r.changedLines,
      changedLineCount: r.changedLineCount,
      linkChanges: r.linkChanges,
      isChangeOnly: true,
    });
  }
  return entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export default function NoteCommentResponses({
  note,
  problems = [],
  testIdPrefix,
}: NoteCommentResponsesProps) {
  const entries = useMemo(() => buildResponseEntries(note), [note]);
  const [expandedAll, setExpandedAll] = useState(false);
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const problemTitle = useMemo(() => {
    const map = new Map(problems.map((p) => [p.id, p.title]));
    return (id: string) => map.get(id) || '問題';
  }, [problems]);

  if (entries.length === 0) return null;
  const visible = expandedAll ? entries : entries.slice(0, INITIAL_LIMIT);

  return (
    <section
      data-testid={`${testIdPrefix}-comment-responses`}
      className="border border-emerald-200 bg-emerald-50/60 rounded-2xl p-4 sm:p-5 space-y-2.5"
    >
      <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
        <span>コメントへの対応</span>
        <span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 rounded">
          {entries.length}件
        </span>
      </h3>
      <ul className="space-y-2">
        {visible.map((e) => {
          const open = openKeys.has(e.key);
          const hasDetail =
            (e.changedLines && e.changedLines.length > 0) ||
            (e.linkChanges && e.linkChanges.length > 0) ||
            !!e.reason;
          return (
            <li
              key={e.key}
              data-testid={`${testIdPrefix}-response-item`}
              className="bg-white border border-emerald-200 rounded-xl px-3 py-2.5"
            >
              <button
                type="button"
                data-testid={`${testIdPrefix}-response-expand-btn`}
                disabled={!hasDetail}
                onClick={() =>
                  setOpenKeys((prev) => {
                    const next = new Set(prev);
                    if (next.has(e.key)) next.delete(e.key);
                    else next.add(e.key);
                    return next;
                  })
                }
                className="w-full text-left cursor-pointer disabled:cursor-default"
              >
                <span className="flex items-start gap-1.5">
                  <span className="flex-1 min-w-0 text-sm leading-relaxed text-slate-800 break-words">
                    {e.isChangeOnly ? (
                      <span className="font-bold">このノートへの変更</span>
                    ) : (
                      <>
                        <span className="font-bold">「{e.question}」</span>
                        {e.quoteText ? (
                          <span className="text-slate-500 text-xs">
                            （「{e.quoteText}」へのコメント）
                          </span>
                        ) : null}
                      </>
                    )}
                    <span className="text-slate-500"> → </span>
                    <span>
                      {formatDate(e.at)}
                      {e.proposer ? ` ${e.proposer}：` : ' '}
                      {e.summary}
                    </span>
                    {e.reason ? (
                      <span className="text-slate-500">（{e.reason}）</span>
                    ) : null}
                    {e.reopened ? (
                      <span className="ml-1 text-[11px] font-extrabold text-amber-700 bg-yellow-100 border border-yellow-300 px-1.5 py-0.5 rounded">
                        未対応に戻っている
                      </span>
                    ) : null}
                  </span>
                  {hasDetail ? (
                    open ? (
                      <ChevronUp className="w-4 h-4 shrink-0 text-slate-500 mt-0.5" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0 text-slate-500 mt-0.5" />
                    )
                  ) : null}
                </span>
              </button>
              {open && hasDetail && (
                <div
                  data-testid={`${testIdPrefix}-response-detail`}
                  className="mt-2 pt-2 border-t border-emerald-100 space-y-2 text-sm text-slate-800"
                >
                  {e.reason && (
                    <p className="break-words">
                      <span className="font-bold text-slate-500 text-xs">理由：</span>
                      {e.reason}
                    </p>
                  )}
                  {e.changedLines && e.changedLines.length > 0 && (
                    <div>
                      <p className="font-bold text-slate-500 text-xs mb-1">変わった行</p>
                      <ul className="space-y-1">
                        {e.changedLines.map((line, i) => (
                          <li
                            key={i}
                            className="bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-1.5 break-words whitespace-pre-wrap"
                          >
                            {line}
                          </li>
                        ))}
                      </ul>
                      {e.changedLineCount && e.changedLineCount > e.changedLines.length ? (
                        <p className="text-xs text-slate-500 mt-1">
                          他{e.changedLineCount - e.changedLines.length}行
                        </p>
                      ) : null}
                    </div>
                  )}
                  {e.linkChanges && e.linkChanges.length > 0 && (
                    <div>
                      <p className="font-bold text-slate-500 text-xs mb-1">付けた紐付け</p>
                      <ul className="space-y-1">
                        {e.linkChanges.map((ch, i) => (
                          <li key={i} className="break-words">
                            <span className="text-slate-600">{ch.anchorText}</span>
                            <span className="text-slate-500"> → </span>
                            {ch.problemIds.map(problemTitle).join('、')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {entries.length > INITIAL_LIMIT && (
        <button
          type="button"
          data-testid={`${testIdPrefix}-responses-more-btn`}
          onClick={() => setExpandedAll((v) => !v)}
          className="px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-extrabold cursor-pointer"
        >
          {expandedAll ? '少なく表示' : `もっと見る（残り${entries.length - INITIAL_LIMIT}件）`}
        </button>
      )}
    </section>
  );
}
