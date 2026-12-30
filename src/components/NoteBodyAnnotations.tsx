/**
 * 経験則ノート本文の表示（v321〜）: コメント＋箇条書きグループ紐付け。
 *
 * - 本文を箇条書きグループ（頭の行＋👆行）とその他に分けて描画する。
 *   グループの下には紐付けた問題の札が並び、右上の＋から問題を付けられる。
 * - 本文を選択すると下に「分かりにくい」「コメントを書く」が出る。
 *   付いた箇所は黄色く光り、横の💬でコメントが開く。
 * - 本文を書き換えて行き先が見つからなくなったコメント・紐付けは、
 *   下の「行き先が見つからないもの」に残す（消さない）。
 * 本文自体は書き換えない。保存は onSaveNote でノート全体を渡す。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2, Plus, X } from 'lucide-react';
import type {
  CrossProblemNote,
  MathProblem,
  NoteBulletGroupLink,
  NoteComment,
  ProblemFolder,
} from '../types';
import { RenderMarkdown } from '../lib/math';
import { normalizeForAnchor, normalizeForAnchorChar } from '../lib/sideMemos';
import {
  activeBulletGroupLinks,
  activeNoteComments,
  createBulletGroupLinkId,
  createNoteCommentId,
  findBlockForComment,
  findGroupBlockForLink,
  isWholeNoteComment,
  manualNoteCommentResolution,
  markdownHeadingText,
  parseNoteBlocks,
  sectionHeadingBlocks,
  sanitizeBulletGroupLinks,
  sanitizeNoteComments,
  type NoteBlock,
} from '../lib/noteAnnotations';
import { ProblemPickerModal } from './ProblemPickerModal';
import { confirmDialog } from './ui/confirm-dialog';

interface NoteBodyAnnotationsProps {
  note: CrossProblemNote;
  problems: MathProblem[];
  folders?: ProblemFolder[];
  tags?: string[];
  onSaveNote: (note: CrossProblemNote) => void;
  /** 紐づいた問題を押したら「次にどうする？」窓を開く（解説へ直接飛ばない。v347〜） */
  onNextAction: (problemId: string) => void;
  testIdPrefix: string;
}

interface PendingSelection {
  quoteText: string;
  anchorBefore: string;
  anchorAfter: string;
}

/** ブロック内の表示テキストから引用を探して黄色く包み、横に💬を置く */
function highlightQuoteInBlock(blockEl: HTMLElement, comment: NoteComment): boolean {
  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-note-annotation-ui]')) return NodeFilter.FILTER_REJECT;
      if (parent.closest('.katex-mathml')) return NodeFilter.FILTER_REJECT;
      if (parent.closest('script, style, button')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const entries: { node: Text; offset: number }[] = [];
  let normalized = '';
  let current: Node | null;
  while ((current = walker.nextNode())) {
    const textNode = current as Text;
    const text = textNode.nodeValue || '';
    for (let i = 0; i < text.length; i++) {
      const n = normalizeForAnchorChar(text[i]);
      for (const ch of n) {
        normalized += ch;
        entries.push({ node: textNode, offset: i });
      }
    }
  }
  const quote = normalizeForAnchor(comment.quoteText);
  if (quote.length < 2 || !normalized) return false;
  let start = normalized.indexOf(quote);
  let length = quote.length;
  if (start < 0) {
    for (const fragLen of [16, 12, 8]) {
      if (fragLen >= quote.length) continue;
      const headIdx = normalized.indexOf(quote.slice(0, fragLen));
      if (headIdx >= 0) {
        start = headIdx;
        length = Math.min(quote.length, normalized.length - start);
        break;
      }
      const tailIdx = normalized.indexOf(quote.slice(-fragLen));
      if (tailIdx >= 0) {
        start = Math.max(0, tailIdx + fragLen - quote.length);
        length = Math.min(quote.length, normalized.length - start);
        break;
      }
    }
  }
  if (start < 0) return false;
  const end = Math.min(normalized.length, start + length);
  // テキストノードごとの区間に分ける
  const segments: { node: Text; from: number; to: number }[] = [];
  for (let i = start; i < end; i++) {
    const entry = entries[i];
    const last = segments[segments.length - 1];
    if (last && last.node === entry.node && last.to === entry.offset) {
      last.to = entry.offset + 1;
    } else {
      segments.push({ node: entry.node, from: entry.offset, to: entry.offset + 1 });
    }
  }
  if (segments.length === 0) return false;
  const resolved = comment.status === 'resolved';
  let lastMark: HTMLElement | null = null;
  // 後ろから包む（前の区間のオフセットがずれないように）
  for (let s = segments.length - 1; s >= 0; s--) {
    const seg = segments[s];
    try {
      const range = document.createRange();
      range.setStart(seg.node, seg.from);
      range.setEnd(seg.node, seg.to);
      const mark = document.createElement('mark');
      mark.dataset.noteCommentMark = comment.id;
      mark.style.backgroundColor = resolved ? 'rgba(253, 224, 71, 0.30)' : 'rgba(253, 224, 71, 0.85)';
      mark.style.color = 'inherit';
      mark.style.borderRadius = '3px';
      mark.style.padding = '0 1px';
      range.surroundContents(mark);
      if (s === segments.length - 1) lastMark = mark;
    } catch {
      /* 区間が要素をまたぐ場合はその区間だけ諦める */
    }
  }
  if (!lastMark) return false;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.noteCommentOpen = comment.id;
  btn.dataset.noteAnnotationUi = 'true';
  btn.textContent = '💬';
  btn.setAttribute('aria-label', 'コメントを開く');
  btn.title = 'コメントを開く';
  btn.style.cssText =
    'display:inline-flex;align-items:center;justify-content:center;min-width:28px;min-height:28px;margin-left:2px;padding:0 4px;border-radius:999px;background:#fef9c3;border:1px solid #fde047;font-size:13px;line-height:1;cursor:pointer;vertical-align:middle;' +
    (resolved ? 'opacity:0.45;' : '');
  lastMark.after(btn);
  return true;
}

function unwrapHighlights(container: HTMLElement) {
  container.querySelectorAll('[data-note-comment-open]').forEach((el) => el.remove());
  container.querySelectorAll('mark[data-note-comment-mark]').forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  });
}

export default function NoteBodyAnnotations({
  note,
  problems,
  folders = [],
  tags = [],
  onSaveNote,
  onNextAction,
  testIdPrefix,
}: NoteBodyAnnotationsProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const blockRefs = useRef(new Map<number, HTMLDivElement>());
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string | null>(null);
  const [newCommentDraft, setNewCommentDraft] = useState<PendingSelection | null>(null);
  const [pickerBlockIndex, setPickerBlockIndex] = useState<number | null>(null);
  // 選択ボタンのタップ直後のclickがパネル背景に当たって閉じるのを防ぐ
  const panelOpenedAtRef = useRef(0);

  const blocks = useMemo(() => parseNoteBlocks(note.content || ''), [note.content]);
  // 節の見出しとして大きく出すブロック（表示だけ。紐付け・コメントの行き先は不変。v350〜）
  const headingBlocks = useMemo(() => sectionHeadingBlocks(blocks), [blocks]);
  // ノート自体へのコメント（scope:'note'）は本文ハイライトの対象外（別欄で表示）
  const comments = useMemo(
    () => activeNoteComments(note).filter((c) => !isWholeNoteComment(c)),
    [note]
  );
  const links = useMemo(() => activeBulletGroupLinks(note), [note]);
  const problemById = useMemo(() => new Map(problems.map((p) => [p.id, p])), [problems]);

  const commentsByBlock = useMemo(() => {
    const map = new Map<number, NoteComment[]>();
    const orphans: NoteComment[] = [];
    for (const c of comments) {
      const block = findBlockForComment(blocks, c);
      if (block) {
        const arr = map.get(block.index) || [];
        arr.push(c);
        map.set(block.index, arr);
      } else {
        orphans.push(c);
      }
    }
    return { map, orphans };
  }, [blocks, comments]);

  const linksByBlock = useMemo(() => {
    const map = new Map<number, NoteBulletGroupLink[]>();
    const orphans: NoteBulletGroupLink[] = [];
    for (const l of links) {
      const block = findGroupBlockForLink(blocks, l);
      if (block) {
        const arr = map.get(block.index) || [];
        arr.push(l);
        map.set(block.index, arr);
      } else {
        orphans.push(l);
      }
    }
    return { map, orphans };
  }, [blocks, links]);

  const commentsKey = comments
    .map((c) => `${c.id}:${c.status}:${c.quoteText}`)
    .join('|');

  // ハイライトの描画（本文・コメントが変わるたびに包み直す）
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    unwrapHighlights(container);
    commentsByBlock.map.forEach((blockComments, blockIndex) => {
      const el = blockRefs.current.get(blockIndex);
      if (!el) return;
      for (const c of blockComments) highlightQuoteInBlock(el, c);
    });
    return () => {
      if (containerRef.current) unwrapHighlights(containerRef.current);
    };
    // commentsKey がコメント側の変化を表す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id, note.content, commentsKey]);

  // 文字選択の検知（この本文の中だけ）
  useEffect(() => {
    const onSelectionChange = () => {
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setPendingSelection(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setPendingSelection(null);
        return;
      }
      const anchorEl =
        range.startContainer.nodeType === Node.ELEMENT_NODE
          ? (range.startContainer as Element)
          : range.startContainer.parentElement;
      if (anchorEl?.closest('[data-note-annotation-ui]')) {
        setPendingSelection(null);
        return;
      }
      const quoteText = sel.toString().trim().slice(0, 500);
      if (quoteText.length < 2) {
        setPendingSelection(null);
        return;
      }
      // 前後の文脈は同じブロック内だけ（選択ボタン等のUI文字を混ぜない）
      const scopeEl = anchorEl?.closest('[data-block-index]') || container;
      const pre = document.createRange();
      pre.selectNodeContents(scopeEl);
      pre.setEnd(range.startContainer, range.startOffset);
      const post = document.createRange();
      post.selectNodeContents(scopeEl);
      post.setStart(range.endContainer, range.endOffset);
      setPendingSelection({
        quoteText,
        anchorBefore: pre.toString().slice(-160),
        anchorAfter: post.toString().slice(0, 160),
      });
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [note.id]);

  const saveComments = useCallback(
    (next: NoteComment[]) => {
      onSaveNote({ ...note, noteComments: next, updatedAt: new Date().toISOString() });
    },
    [note, onSaveNote]
  );

  const saveLinks = useCallback(
    (next: NoteBulletGroupLink[]) => {
      onSaveNote({ ...note, bulletGroupLinks: next, updatedAt: new Date().toISOString() });
    },
    [note, onSaveNote]
  );

  const addComment = useCallback(
    (sel: PendingSelection, text: string) => {
      const now = new Date().toISOString();
      const comment: NoteComment = {
        id: createNoteCommentId(),
        quoteText: sel.quoteText,
        anchorBefore: sel.anchorBefore,
        anchorAfter: sel.anchorAfter,
        text,
        status: 'open',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      saveComments([...sanitizeNoteComments(note.noteComments), comment]);
      setPendingSelection(null);
      setNewCommentDraft(null);
      window.getSelection()?.removeAllRanges();
    },
    [note.noteComments, saveComments]
  );

  const updateComment = useCallback(
    (id: string, patch: Partial<NoteComment>) => {
      const now = new Date().toISOString();
      saveComments(
        sanitizeNoteComments(note.noteComments).map((c) =>
          c.id === id ? { ...c, ...patch, updatedAt: now } : c
        )
      );
    },
    [note.noteComments, saveComments]
  );

  const pickerBlock =
    pickerBlockIndex !== null ? blocks.find((b) => b.index === pickerBlockIndex) || null : null;
  const pickerLinks = pickerBlock ? linksByBlock.map.get(pickerBlock.index) || [] : [];

  const toggleGroupProblem = useCallback(
    (block: NoteBlock, problemId: string) => {
      const now = new Date().toISOString();
      const all = sanitizeBulletGroupLinks(note.bulletGroupLinks);
      const existing = (linksByBlock.map.get(block.index) || []).find(
        (l) => l.problemId === problemId
      );
      if (existing) {
        saveLinks(
          all.map((l) => (l.id === existing.id ? { ...l, deletedAt: now, updatedAt: now } : l))
        );
        return;
      }
      if (!block.headText) return;
      const record: NoteBulletGroupLink = {
        id: createBulletGroupLinkId(),
        anchorText: block.headText,
        ...(block.prevHeadText ? { anchorBefore: block.prevHeadText } : {}),
        ...(block.nextHeadText ? { anchorAfter: block.nextHeadText } : {}),
        problemId,
        addedBy: 'user',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      saveLinks([...all, record]);
    },
    [note.bulletGroupLinks, linksByBlock, saveLinks]
  );

  const removeGroupLink = useCallback(
    (linkId: string) => {
      const now = new Date().toISOString();
      saveLinks(
        sanitizeBulletGroupLinks(note.bulletGroupLinks).map((l) =>
          l.id === linkId ? { ...l, deletedAt: now, updatedAt: now } : l
        )
      );
    },
    [note.bulletGroupLinks, saveLinks]
  );

  const openComment = openCommentId
    ? comments.find((c) => c.id === openCommentId) || null
    : null;

  const renderLinkChip = (link: NoteBulletGroupLink) => {
    const prob = problemById.get(link.problemId);
    return (
      <span
        key={link.id}
        data-note-annotation-ui="true"
        className="inline-flex items-center gap-0.5 max-w-full bg-indigo-50 border border-indigo-200 rounded-full pl-2.5 pr-1 py-0.5"
      >
        <button
          type="button"
          data-testid={`${testIdPrefix}-group-chip`}
          data-problem-id={link.problemId}
          disabled={!prob}
          onClick={() => prob && onNextAction(link.problemId)}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 disabled:text-slate-500 cursor-pointer min-w-0"
          title={prob ? 'この問題を次にどうするか決める' : '削除された問題'}
        >
          <Link2 className="w-3 h-3 shrink-0" />
          <span className="truncate max-w-[180px] sm:max-w-[260px]">
            {prob ? prob.title || '（無題の問題）' : '（削除された問題）'}
          </span>
        </button>
        <button
          type="button"
          data-testid={`${testIdPrefix}-group-chip-remove`}
          onClick={() => removeGroupLink(link.id)}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-indigo-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
          aria-label="この問題の紐付けを外す"
          title="紐付けを外す"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </span>
    );
  };

  return (
    <div
      ref={containerRef}
      data-testid={`${testIdPrefix}-note-body`}
      onClick={(e) => {
        const target = (e.target as Element).closest?.('[data-note-comment-open]');
        if (target) {
          const id = (target as HTMLElement).dataset.noteCommentOpen;
          if (id) {
            setOpenCommentId(id);
            setDraftText(null);
          }
        }
      }}
    >
      {blocks.map((block, blockPos) => {
        const blockLinks = linksByBlock.map.get(block.index) || [];
        const headingText = headingBlocks.get(block.index);
        const isHeading = !!headingText;
        const bodyClass =
          'space-y-3 font-sans leading-[2.0] text-[15px] md:text-[17px] text-slate-800 w-full';
        const renderOtherLines = () => {
          // Markdown見出し行は節の帯として出し、残りはそのまま描画する
          const segments: { heading?: string; lines: string[] }[] = [];
          for (const line of block.lines) {
            const md = markdownHeadingText(line);
            if (md) segments.push({ heading: md, lines: [] });
            else if (segments.length > 0 && !segments[segments.length - 1].heading) {
              segments[segments.length - 1].lines.push(line);
            } else segments.push({ lines: [line] });
          }
          return segments.map((seg, i) =>
            seg.heading ? (
              <div
                key={i}
                data-testid={`${testIdPrefix}-section-heading`}
                className="mt-6 first:mt-0 bg-indigo-50 border-l-4 border-indigo-500 rounded-r-xl px-3 py-2"
              >
                <RenderMarkdown
                  text={seg.heading}
                  className="font-sans text-[17px] md:text-[19px] font-extrabold text-indigo-950 leading-snug"
                />
              </div>
            ) : (
              <RenderMarkdown key={i} text={seg.lines.join('\n')} className={bodyClass} />
            )
          );
        };
        const renderGroupLines = () => {
          if (block.lines.join('\n').includes('$$')) {
            return <RenderMarkdown text={block.lines.join('\n')} className={bodyClass} />;
          }
          return block.lines.map((line, i) => {
            const isFinger = /^\s*(・|[-*+]\s+|\d+[.)]\s+)?👆/.test(line);
            if (i === 0) {
              return (
                <div key={i} className="font-bold text-slate-900">
                  <RenderMarkdown text={line} className={bodyClass} />
                </div>
              );
            }
            if (isFinger) {
              return (
                <div
                  key={i}
                  data-testid={`${testIdPrefix}-finger-line`}
                  className="ml-5 text-[13px] md:text-[15px] text-slate-500 leading-[1.9]"
                >
                  <RenderMarkdown
                    text={line}
                    className="font-sans leading-[1.9] text-slate-500 w-full"
                  />
                </div>
              );
            }
            return (
              <div key={i} className="ml-5">
                <RenderMarkdown text={line} className={bodyClass} />
              </div>
            );
          });
        };
        return (
          <div
            key={`${note.id}-${block.index}`}
            ref={(el) => {
              if (el) blockRefs.current.set(block.index, el);
              else blockRefs.current.delete(block.index);
            }}
            data-testid={
              isHeading
                ? `${testIdPrefix}-section-heading`
                : block.kind === 'group'
                  ? `${testIdPrefix}-note-group`
                  : undefined
            }
            data-block-index={block.index}
            className={
              isHeading
                ? `${blockPos === 0 ? '' : 'mt-7'} bg-indigo-50 border-l-4 border-indigo-500 rounded-r-xl px-3 py-2.5`
                : block.kind === 'group'
                  ? `relative pr-9 ${blockPos === 0 ? '' : 'mt-3 pt-3 border-t border-slate-200/80'}`
                  : undefined
            }
          >
            {isHeading ? (
              <RenderMarkdown
                text={headingText}
                className="font-sans text-[17px] md:text-[19px] font-extrabold text-indigo-950 leading-snug"
              />
            ) : block.kind === 'group' ? (
              renderGroupLines()
            ) : (
              renderOtherLines()
            )}
            {block.kind === 'group' && !isHeading && (
              <>
                <button
                  type="button"
                  data-note-annotation-ui="true"
                  data-testid={`${testIdPrefix}-group-add-btn`}
                  data-block-index={block.index}
                  onClick={() => setPickerBlockIndex(block.index)}
                  className="absolute top-3 right-0 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:text-indigo-700 hover:border-indigo-300 shadow-2xs cursor-pointer"
                  aria-label="この箇条書きに問題を付ける"
                  title="この箇条書きに問題を付ける"
                >
                  <Plus className="w-4 h-4" />
                </button>
                {blockLinks.length > 0 && (
                  <div
                    data-note-annotation-ui="true"
                    className="flex flex-wrap items-center gap-1.5 mt-1.5 mb-1 ml-5"
                  >
                    {blockLinks.map(renderLinkChip)}
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-group-add-more-btn`}
                      onClick={() => setPickerBlockIndex(block.index)}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1 cursor-pointer"
                    >
                      ＋問題を付ける
                    </button>
                  </div>
                )}
              </>
            )}
            {isHeading && blockLinks.length > 0 && (
              <div
                data-note-annotation-ui="true"
                className="flex flex-wrap items-center gap-1.5 mt-1.5"
              >
                {blockLinks.map(renderLinkChip)}
              </div>
            )}
          </div>
        );
      })}

      {(commentsByBlock.orphans.length > 0 || linksByBlock.orphans.length > 0) && (
        <div
          data-note-annotation-ui="true"
          data-testid={`${testIdPrefix}-note-orphans`}
          className="mt-4 border border-amber-200 bg-amber-50/60 rounded-xl p-3 space-y-2"
        >
          <p className="text-[11px] font-extrabold text-amber-800">
            行き先が見つからないもの（本文を書き換えたため。消えていません）
          </p>
          {commentsByBlock.orphans.map((c) => (
            <button
              key={c.id}
              type="button"
              data-testid={`${testIdPrefix}-orphan-comment`}
              onClick={() => {
                setOpenCommentId(c.id);
                setDraftText(null);
              }}
              className={`block w-full text-left text-xs bg-white border border-amber-200 rounded-lg px-3 py-2 cursor-pointer ${
                c.status === 'resolved' ? 'opacity-50' : ''
              }`}
            >
              💬 「{c.quoteText}」— {c.text}
              {c.status === 'resolved' ? '（対応済み）' : ''}
            </button>
          ))}
          {linksByBlock.orphans.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {linksByBlock.orphans.map(renderLinkChip)}
            </div>
          )}
        </div>
      )}

      {/* 選択時のボタン（下部固定・スマホでも被らない） */}
      {pendingSelection && !newCommentDraft && (
        <div
          data-note-annotation-ui="true"
          data-testid={`${testIdPrefix}-comment-toolbar`}
          className="fixed left-1/2 -translate-x-1/2 bottom-[calc(64px+env(safe-area-inset-bottom)+0.75rem)] z-[60] flex items-center gap-2 bg-slate-900 text-white rounded-full shadow-2xl px-2 py-1.5 max-w-[94vw]"
        >
          <button
            type="button"
            data-testid={`${testIdPrefix}-comment-wakaranai-btn`}
            onPointerDown={(e) => { e.preventDefault(); addComment(pendingSelection, '分かりにくい'); }}
            onClick={() => addComment(pendingSelection, '分かりにくい')}
            className="px-3.5 py-2 rounded-full bg-amber-400 text-slate-900 text-sm font-extrabold cursor-pointer whitespace-nowrap active:scale-95"
          >
            分かりにくい
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-comment-write-btn`}
            onPointerDown={(e) => { e.preventDefault(); panelOpenedAtRef.current = Date.now(); setNewCommentDraft(pendingSelection); setPendingSelection(null); }}
            onClick={() => setNewCommentDraft(pendingSelection)}
            className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-sm font-extrabold cursor-pointer whitespace-nowrap active:scale-95"
          >
            コメントを書く
          </button>
          <button
            type="button"
            aria-label="閉じる"
            onPointerDown={(e) => { e.preventDefault(); setPendingSelection(null); window.getSelection()?.removeAllRanges(); }}
            onClick={() => {
              setPendingSelection(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* コメントを書く／開くパネル */}
      {(newCommentDraft || openComment) && (
        <div
          data-note-annotation-ui="true"
          className="fixed inset-0 z-[70] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (Date.now() - panelOpenedAtRef.current < 600) return;
            setNewCommentDraft(null);
            setOpenCommentId(null);
            setDraftText(null);
          }}
        >
          <div
            data-testid={`${testIdPrefix}-comment-panel`}
            className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl p-4 space-y-3 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-extrabold text-slate-800">
                💬 {newCommentDraft ? 'コメントを書く' : 'コメント'}
              </p>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => {
                  setNewCommentDraft(null);
                  setOpenCommentId(null);
                  setDraftText(null);
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <blockquote className="text-xs text-slate-600 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2 leading-relaxed break-words">
              {(newCommentDraft || openComment)?.quoteText}
            </blockquote>
            {newCommentDraft ? (
              <>
                <textarea
                  data-testid={`${testIdPrefix}-comment-input`}
                  autoFocus
                  value={draftText ?? ''}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="どこが分かりにくいか書く"
                  className="w-full min-h-[96px] border border-slate-300 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-comment-save-btn`}
                  disabled={!(draftText || '').trim()}
                  onClick={() => addComment(newCommentDraft, (draftText || '').trim())}
                  className="w-full py-2.5 rounded-xl bg-amber-400 disabled:bg-slate-200 disabled:text-slate-500 text-slate-900 text-sm font-extrabold cursor-pointer"
                >
                  コメントを付ける
                </button>
              </>
            ) : openComment ? (
              <>
                {draftText !== null ? (
                  <>
                    <textarea
                      data-testid={`${testIdPrefix}-comment-input`}
                      autoFocus
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      className="w-full min-h-[96px] border border-slate-300 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-comment-save-btn`}
                        disabled={!draftText.trim()}
                        onClick={() => {
                          updateComment(openComment.id, { text: draftText.trim() });
                          setDraftText(null);
                        }}
                        className="flex-1 py-2.5 rounded-xl bg-amber-400 disabled:bg-slate-200 text-slate-900 text-sm font-extrabold cursor-pointer"
                      >
                        保存する
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftText(null)}
                        className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold cursor-pointer"
                      >
                        やめる
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p
                      data-testid={`${testIdPrefix}-comment-text`}
                      className={`text-sm leading-relaxed break-words whitespace-pre-wrap ${
                        openComment.status === 'resolved' ? 'text-slate-500' : 'text-slate-800'
                      }`}
                    >
                      {openComment.text}
                    </p>
                    <p className="text-[11px] font-bold text-slate-500">
                      {openComment.status === 'resolved' ? '対応済み' : '未対応'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-comment-resolve-btn`}
                        onClick={() =>
                          updateComment(
                            openComment.id,
                            openComment.status === 'resolved'
                              ? { status: 'open' }
                              : {
                                  status: 'resolved',
                                  resolution: manualNoteCommentResolution(
                                    new Date().toISOString()
                                  ),
                                }
                          )
                        }
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                      >
                        {openComment.status === 'resolved' ? '未対応に戻す' : '対応済みにする'}
                      </button>
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-comment-edit-btn`}
                        onClick={() => setDraftText(openComment.text)}
                        className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold cursor-pointer"
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-comment-delete-btn`}
                        onClick={async () => {
                          if (
                            await confirmDialog({
                              message: 'このコメントを削除しますか？',
                              confirmText: '削除する',
                              danger: true,
                            })
                          ) {
                            updateComment(openComment.id, {
                              deletedAt: new Date().toISOString(),
                            });
                            setOpenCommentId(null);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold cursor-pointer"
                      >
                        削除
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      {pickerBlock && (
        <ProblemPickerModal
          isOpen
          onClose={() => setPickerBlockIndex(null)}
          problems={problems}
          folders={folders}
          tags={tags}
          activeNoteTitle={`${note.title || '経験則ノート'}｜${(pickerBlock.headText || '').slice(0, 40)}`}
          relatedProblemIds={pickerLinks.map((l) => l.problemId)}
          onToggleProblemLink={(problemId) => toggleGroupProblem(pickerBlock, problemId)}
          onClearAllLinks={() => {
            const now = new Date().toISOString();
            const ids = new Set(pickerLinks.map((l) => l.id));
            saveLinks(
              sanitizeBulletGroupLinks(note.bulletGroupLinks).map((l) =>
                ids.has(l.id) ? { ...l, deletedAt: now, updatedAt: now } : l
              )
            );
          }}
          onBatchAddLinks={(problemIds) => {
            if (!pickerBlock.headText) return;
            const now = new Date().toISOString();
            const existingIds = new Set(pickerLinks.map((l) => l.problemId));
            const additions = problemIds
              .filter((id) => !existingIds.has(id))
              .map(
                (problemId): NoteBulletGroupLink => ({
                  id: createBulletGroupLinkId(),
                  anchorText: pickerBlock.headText as string,
                  ...(pickerBlock.prevHeadText
                    ? { anchorBefore: pickerBlock.prevHeadText }
                    : {}),
                  ...(pickerBlock.nextHeadText
                    ? { anchorAfter: pickerBlock.nextHeadText }
                    : {}),
                  problemId,
                  addedBy: 'user',
                  createdAt: now,
                  updatedAt: now,
                  deletedAt: null,
                })
              );
            if (additions.length > 0) {
              saveLinks([...sanitizeBulletGroupLinks(note.bulletGroupLinks), ...additions]);
            }
          }}
          onBatchRemoveLinks={(problemIds) => {
            const now = new Date().toISOString();
            const removeSet = new Set(problemIds);
            const ids = new Set(
              pickerLinks.filter((l) => removeSet.has(l.problemId)).map((l) => l.id)
            );
            if (ids.size > 0) {
              saveLinks(
                sanitizeBulletGroupLinks(note.bulletGroupLinks).map((l) =>
                  ids.has(l.id) ? { ...l, deletedAt: now, updatedAt: now } : l
                )
              );
            }
          }}
        />
      )}
    </div>
  );
}
