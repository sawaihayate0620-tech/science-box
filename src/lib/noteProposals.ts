/**
 * ノート提案（v197〜）の適用まわりの純粋関数。
 * データ形式は lib/musePatrol.ts の MuseNoteProposal を参照。
 * ここは「対象ノートを引く」「競合かどうか」「選んだ行だけを本文へ反映する」
 * だけを担い、保存・同期には触らない。
 */
import type {
  AppliedProposalCheck,
  MuseNoteProposal,
  MuseNoteProposalKind,
} from './musePatrol';
import type {
  CrossProblemNote,
  NoteBulletGroupLink,
  NoteComment,
  NoteCommentResolution,
  NoteProposalChangeRecord,
} from '../types';
import {
  appendNoteProposalChange,
  applyGroupProblemLinkChanges,
  findGroupBlockForLink,
  groupLinkChangesResolvable,
  parseNoteBlocks,
  RESOLUTION_CHANGED_LINE_LIMIT,
  RESOLUTION_LINK_CHANGE_LIMIT,
  type GroupProblemLinkChange,
} from './noteAnnotations';

/**
 * 提案が対応したノートコメントのID一覧（v335〜）。
 * grounds に `noteComment:<コメントID>` と書かれたものだけを拾う。
 */
export function proposalNoteCommentIds(proposal: MuseNoteProposal): string[] {
  const ids: string[] = [];
  for (const g of proposal.grounds || []) {
    const m = /^noteComment:(.+)$/.exec((g || '').trim());
    if (m && m[1].trim() && !ids.includes(m[1].trim())) ids.push(m[1].trim());
  }
  return ids;
}

/**
 * 指定IDの未対応コメントを対応済みにする（v335〜）。
 * 削除済み・既に対応済みのものは触らない。変化が無ければ元の配列をそのまま返す。
 * updatedAt を進めるので、同期マージ（新しい updatedAt が勝つ）で未対応に戻らない。
 */
export function resolveNoteComments(
  comments: NoteComment[] | undefined,
  commentIds: string[],
  now: string,
  resolution?: NoteCommentResolution
): NoteComment[] {
  const list = comments || [];
  if (commentIds.length === 0) return list;
  const idSet = new Set(commentIds);
  let changed = false;
  const next = list.map((c) => {
    if (!idSet.has(c.id) || c.deletedAt) return c;
    if (c.status === 'open') {
      changed = true;
      return {
        ...c,
        status: 'resolved' as const,
        updatedAt: now,
        ...(resolution ? { resolution } : {}),
      };
    }
    // 既に対応済みでも記録が無ければ補う（履歴からの補完。v349〜）
    if (resolution && !c.resolution) {
      changed = true;
      return { ...c, resolution };
    }
    return c;
  });
  return changed ? next : list;
}

/**
 * 提案から「対応の記録」を作る（v349〜）。
 * 変わった行は先頭8行・各200字、紐付けは8グループまで残す。
 */
export function buildProposalResolution(
  proposal: MuseNoteProposal,
  appliedLines: string[],
  at: string
): NoteCommentResolution {
  const lines = (appliedLines || []).filter((l) => l.trim().length > 0);
  const linkChanges: { anchorText: string; problemIds: string[] }[] = [];
  for (const ch of proposal.addGroupProblemLinks || []) {
    if (ch.problemIds.length > 0) {
      linkChanges.push({ anchorText: ch.anchorText.slice(0, 200), problemIds: [...ch.problemIds] });
    }
  }
  if ((proposal.addRelatedProblemIds || []).length > 0) {
    linkChanges.push({
      anchorText: '関連問題',
      problemIds: [...(proposal.addRelatedProblemIds || [])],
    });
  }
  return {
    at,
    proposer: proposal.proposer || '',
    reason: proposal.reason || '',
    summary: proposalSummaryLine(proposal, proposal.targetTitle)
      .replace(`『${proposal.targetTitle}』`, '')
      .replace(/^[のをは]/, ''),
    proposalId: proposal.id,
    ...(lines.length > 0
      ? {
          changedLines: lines
            .slice(0, RESOLUTION_CHANGED_LINE_LIMIT)
            .map((l) => l.slice(0, 200)),
          changedLineCount: lines.length,
        }
      : {}),
    ...(linkChanges.length > 0
      ? { linkChanges: linkChanges.slice(0, RESOLUTION_LINK_CHANGE_LIMIT) }
      : {}),
  };
}

/** 提案からノート側の変更記録を作る（v349〜） */
export function buildProposalChangeRecord(
  proposal: MuseNoteProposal,
  appliedLines: string[],
  at: string
): NoteProposalChangeRecord {
  const r = buildProposalResolution(proposal, appliedLines, at);
  return {
    proposalId: proposal.id,
    at: r.at,
    proposer: r.proposer,
    reason: r.reason,
    summary: r.summary,
    ...(r.changedLines ? { changedLines: r.changedLines } : {}),
    ...(r.changedLineCount ? { changedLineCount: r.changedLineCount } : {}),
    ...(r.linkChanges ? { linkChanges: r.linkChanges } : {}),
  };
}

/**
 * 既に取り込み済み（applied）の提案分を補う計画（v335〜、v349で拡張）。
 * - 対応コメントを閉じ、対応の記録（resolution）を付ける
 * - ノート側の変更記録（recentProposalChanges）が無ければ補う
 * この機能より前に取り込まれた提案分を、次に開いた時にまとめて補う移行処理。
 * 本人が取り込み後にコメントを未対応へ戻した分（updatedAt が appliedAt より
 * 新しい）は閉じ直さない。却下された提案は対象外。
 * 履歴整理で消えた提案は補えない（作り話で補わない）。
 */
export function planResolveAppliedProposalComments(
  proposals: MuseNoteProposal[],
  notes: CrossProblemNote[],
  now: string
): CrossProblemNote[] {
  const working = new Map<string, CrossProblemNote>(notes.map((n) => [n.id, n]));
  const changedIds = new Set<string>();
  for (const proposal of proposals) {
    if (proposal.status !== 'applied') continue;
    const appliedAt = proposal.appliedAt || proposal.statusUpdatedAt || '';
    const target =
      (proposal.appliedNoteId ? working.get(proposal.appliedNoteId) : undefined) ??
      findProposalTargetNote(proposal, Array.from(working.values()));
    if (!target) continue;
    const appliedLines =
      proposal.appliedLines && proposal.appliedLines.length > 0
        ? proposal.appliedLines
        : proposal.lines;
    let next: CrossProblemNote = target;
    let changed = false;
    const commentIds = proposalNoteCommentIds(proposal);
    if (commentIds.length > 0) {
      const closable = (target.noteComments || [])
        .filter(
          (c) =>
            commentIds.includes(c.id) &&
            !c.deletedAt &&
            (c.status === 'resolved'
              ? !c.resolution
              : !appliedAt || (c.updatedAt || '') <= appliedAt)
        )
        .map((c) => c.id);
      if (closable.length > 0) {
        const resolution = buildProposalResolution(
          proposal,
          appliedLines,
          appliedAt || now
        );
        const nextComments = resolveNoteComments(
          target.noteComments,
          closable,
          now,
          resolution
        );
        if (nextComments !== target.noteComments) {
          next = { ...next, noteComments: nextComments };
          changed = true;
        }
      }
    }
    if (!(target.recentProposalChanges || []).some((r) => r.proposalId === proposal.id)) {
      next = {
        ...next,
        recentProposalChanges: appendNoteProposalChange(
          target.recentProposalChanges,
          buildProposalChangeRecord(proposal, appliedLines, appliedAt || now)
        ),
      };
      changed = true;
    }
    if (changed) {
      working.set(target.id, next);
      changedIds.add(target.id);
    }
  }
  return Array.from(changedIds)
    .map((id) => working.get(id))
    .filter((n): n is CrossProblemNote => !!n);
}

/**
 * 取り込み済み提案の効果点検と自己修復の計画（v348〜）。
 * 「取り込み済みなのに効果がノートに残っていない」状態（古い版のノートが
 * 後から上書きした等）を開いた時に見つけ、欠けた分だけ入れ直す。
 * 本人の後からの編集を上書きしないための線引き:
 * - 本文・関連問題の入れ直しは、ノートの updatedAt が取り込み時刻より
 *   古い時だけ（古い版が勝ったことが明らかな時）。
 * - グループ紐付けは、記録自体が無い時だけ入れ直す。本人が外した記録
 *   （deletedAt）があれば絶対に入れ直さない。
 * - edit は置換前（before）が今の本文にそのままある時だけ入れ直す。
 *   無ければ競合として触らない。大きな書き換えで原文を残していない
 *   記録（印だけ）は欠けを検出できても自動復元はしない。
 * 戻り値は更新が必要なノートの最終形だけ（変化が無ければ空）。
 */
export function planProposalEffectSweep(
  checks: AppliedProposalCheck[],
  notes: CrossProblemNote[],
  knownProblemIds: ReadonlySet<string> | string[] | undefined,
  now: string
): CrossProblemNote[] {
  const known = knownProblemIds ? new Set(knownProblemIds) : null;
  const working = new Map<string, CrossProblemNote>(notes.map((n) => [n.id, n]));
  // 「古い版が勝ったか」は点検前の updatedAt で判定する。同じノートへ複数の
  // 提案を入れ直す時、先に入れた分で updatedAt が進んで後ろが弾かれないため。
  const originalUpdatedAt = new Map(notes.map((n) => [n.id, n.updatedAt || '']));
  const changedIds = new Set<string>();
  const ordered = [...checks].sort((a, b) =>
    a.appliedAt < b.appliedAt ? -1 : a.appliedAt > b.appliedAt ? 1 : 0
  );
  for (const check of ordered) {
    if (check.kind === 'new-note') continue;
    const target =
      (check.targetNoteId ? working.get(check.targetNoteId) : undefined) ??
      Array.from(working.values()).find(
        (n) => (n.title || '').trim() === (check.targetTitle || '').trim()
      );
    if (!target) continue;
    const noteIsOlder = (originalUpdatedAt.get(target.id) || '') < check.appliedAt;
    let next: CrossProblemNote = target;
    let changed = false;

    // 本文（edit / add-line）: 古い版が勝った時だけ、置換前がそのままある場合に入れ直す
    if (noteIsOlder && (check.kind === 'edit' || check.kind === 'add-line')) {
      const lines = check.appliedLines || [];
      const content = next.content || '';
      const missingLines = lines.filter((l) => l.trim() && !content.includes(l));
      if (lines.length > 0 && missingLines.length > 0) {
        if (check.kind === 'edit') {
          if (check.before && content.includes(check.before)) {
            next = { ...next, content: content.replace(check.before, lines.join('\n')) };
            changed = true;
          }
        } else {
          const synthetic: MuseNoteProposal = {
            id: check.id,
            proposer: '',
            createdAt: check.appliedAt,
            targetTitle: check.targetTitle,
            kind: 'add-line',
            ...(check.section ? { section: check.section } : {}),
            lines: missingLines,
            reason: '',
            grounds: [],
            status: 'applied',
          };
          const inserted = applyProposalToContent(synthetic, next, missingLines);
          if (inserted != null && inserted !== next.content) {
            next = { ...next, content: inserted };
            changed = true;
          }
        }
      }
    }

    // 関連問題: 古い版が勝った時だけ入れ直す／外し直す
    if (noteIsOlder) {
      const addIds = (check.addRelatedProblemIds || []).filter(
        (id) => !known || known.has(id)
      );
      const removeIds = check.removeRelatedProblemIds || [];
      if (addIds.length > 0 || removeIds.length > 0) {
        const nextRelated = applyRelatedProblemChanges(next.relatedProblemIds, addIds, removeIds);
        if (JSON.stringify(nextRelated) !== JSON.stringify(next.relatedProblemIds || [])) {
          next = { ...next, relatedProblemIds: nextRelated };
          changed = true;
        }
      }
    }

    // グループ紐付け: 記録自体が無い問題だけ入れ直す（外した記録があれば触らない）
    const addGroup = filterGroupLinkChanges(check.addGroupProblemLinks, known);
    if (addGroup.length > 0) {
      const blocks = parseNoteBlocks(next.content || '');
      const existing = next.bulletGroupLinks || [];
      const missingChanges = addGroup
        .map((ch) => {
          const block = findGroupBlockForLink(blocks, { anchorText: ch.anchorText });
          if (!block) return null;
          const missing = ch.problemIds.filter((pid) => {
            const records = existing.filter((l) => l.problemId === pid);
            if (records.some((l) => l.deletedAt)) return false;
            return !records.some(
              (l) => findGroupBlockForLink(blocks, l)?.index === block.index
            );
          });
          return missing.length > 0 ? { anchorText: ch.anchorText, problemIds: missing } : null;
        })
        .filter((ch): ch is GroupProblemLinkChange => !!ch);
      if (missingChanges.length > 0) {
        const nextLinks = applyGroupProblemLinkChanges(
          next.bulletGroupLinks,
          next.content || '',
          missingChanges,
          undefined,
          { now, proposalId: check.id }
        );
        if (JSON.stringify(nextLinks) !== JSON.stringify(next.bulletGroupLinks || [])) {
          next = { ...next, bulletGroupLinks: nextLinks };
          changed = true;
        }
      }
    }
    // グループ紐付け外し: 古い版が勝った時だけ外し直す
    if (noteIsOlder && (check.removeGroupProblemLinks || []).length > 0) {
      const nextLinks = applyGroupProblemLinkChanges(
        next.bulletGroupLinks,
        next.content || '',
        undefined,
        check.removeGroupProblemLinks,
        { now, proposalId: check.id }
      );
      if (JSON.stringify(nextLinks) !== JSON.stringify(next.bulletGroupLinks || [])) {
        next = { ...next, bulletGroupLinks: nextLinks };
        changed = true;
      }
    }

    // 対応コメント: 本人が未対応へ戻した分（updatedAt が取り込みより新しい）は閉じ直さない
    if ((check.commentIds || []).length > 0) {
      const closable = (next.noteComments || [])
        .filter(
          (c) =>
            check.commentIds!.includes(c.id) &&
            c.status === 'open' &&
            !c.deletedAt &&
            (c.updatedAt || '') <= check.appliedAt
        )
        .map((c) => c.id);
      if (closable.length > 0) {
        next = {
          ...next,
          noteComments: resolveNoteComments(next.noteComments, closable, now, {
            at: check.appliedAt,
            proposer: check.proposer || '',
            reason: check.reason || '',
            summary: '',
            proposalId: check.id,
            ...(check.appliedLines?.length
              ? {
                  changedLines: check.appliedLines.slice(0, RESOLUTION_CHANGED_LINE_LIMIT),
                  changedLineCount: check.appliedLines.length,
                }
              : {}),
            ...(check.addGroupProblemLinks?.length
              ? { linkChanges: check.addGroupProblemLinks.slice(0, RESOLUTION_LINK_CHANGE_LIMIT) }
              : {}),
          }),
        };
        changed = true;
      }
    }

    if (changed) {
      working.set(target.id, { ...next, updatedAt: now });
      changedIds.add(target.id);
    }
  }
  return Array.from(changedIds)
    .map((id) => working.get(id))
    .filter((n): n is CrossProblemNote => !!n);
}

/** 提案の対象ノートを引く（ID優先、無ければタイトルの完全一致）。new-note は常に対象なし */
export function findProposalTargetNote(
  proposal: MuseNoteProposal,
  notes: CrossProblemNote[]
): CrossProblemNote | null {
  if (proposal.kind === 'new-note') return null;
  if (proposal.targetNoteId) {
    const byId = notes.find((n) => n.id === proposal.targetNoteId);
    if (byId) return byId;
  }
  const title = (proposal.targetTitle || '').trim();
  if (!title) return null;
  return notes.find((n) => (n.title || '').trim() === title) ?? null;
}

/**
 * edit 提案の競合判定: 対象ノートが見つからない、または before が現在の本文に
 * そのまま含まれていなければ「そのまま入れられない」。
 * link（紐付けだけ・v206〜）は対象ノートが見つからない時だけ競合。
 */
export function isProposalConflicted(
  proposal: MuseNoteProposal,
  notes: CrossProblemNote[]
): boolean {
  if (proposal.kind === 'new-note') return false;
  const note = findProposalTargetNote(proposal, notes);
  if (!note) return true;
  if (proposal.kind === 'edit') {
    if (!proposal.before || !note.content.includes(proposal.before)) return true;
  }
  // グループ紐付けの行き先が本文に無ければ競合（誤った行に付けない）
  if (
    !groupLinkChangesResolvable(note.content || '', proposal.addGroupProblemLinks) ||
    !groupLinkChangesResolvable(note.content || '', proposal.removeGroupProblemLinks)
  ) {
    return true;
  }
  return false;
}

/** 見出し行かどうか（# で始まる行） */
function isHeadingLine(line: string): boolean {
  return /^#{1,6}\s/.test(line.trim());
}

/**
 * add-line の挿入: section が指定され、その文字列を含む見出し行があれば
 * そのセクションの末尾（次の見出しの直前）へ。無ければ本文の末尾へ足す。
 */
function insertLinesIntoContent(content: string, lines: string[], section?: string): string {
  if (lines.length === 0) return content;
  const block = lines.join('\n');
  if (section) {
    const bodyLines = content.split('\n');
    const headingIdx = bodyLines.findIndex(
      (l) => isHeadingLine(l) && l.includes(section)
    );
    if (headingIdx >= 0) {
      let insertAt = bodyLines.length;
      for (let i = headingIdx + 1; i < bodyLines.length; i++) {
        if (isHeadingLine(bodyLines[i])) {
          insertAt = i;
          break;
        }
      }
      // セクション末尾の空行は挿入位置の後ろへ回す
      while (insertAt > headingIdx + 1 && bodyLines[insertAt - 1].trim() === '') {
        insertAt -= 1;
      }
      bodyLines.splice(insertAt, 0, ...lines);
      return bodyLines.join('\n');
    }
  }
  const base = content.replace(/\s+$/, '');
  return base ? `${base}\n${block}\n` : `${block}\n`;
}

/**
 * 選んだ行だけを対象ノートの本文へ反映した新しい本文を返す。
 * - add-line: 選んだ行を section の末尾（無ければ本文末尾）へ追加
 * - edit: before を、選んだ行を改行でつないだ文字列へ置き換える
 * 反映できなければ null。
 */
export function applyProposalToContent(
  proposal: MuseNoteProposal,
  note: CrossProblemNote,
  selectedLines: string[]
): string | null {
  // link は本文を変えない。行を全部外して紐付けだけ取り込む場合も本文はそのまま（v206〜）
  if (proposal.kind === 'link') return note.content || '';
  if (selectedLines.length === 0) return note.content || '';
  if (proposal.kind === 'add-line') {
    return insertLinesIntoContent(note.content || '', selectedLines, proposal.section);
  }
  if (proposal.kind === 'edit') {
    if (!proposal.before || !(note.content || '').includes(proposal.before)) return null;
    return (note.content || '').replace(proposal.before, selectedLines.join('\n'));
  }
  return null;
}

/**
 * 受信箱カードの頭に出す1行サマリー（v210〜）。
 * 開かなくても「どのノートに何が起きるか」が分かる形にする。
 * targetName は表示用の対象ノート名（解決済みのタイトル等）を渡す。
 */
export function proposalSummaryLine(proposal: MuseNoteProposal, targetName: string): string {
  const name = `『${targetName}』`;
  const addLinks =
    (proposal.addRelatedProblemIds || []).length +
    (proposal.addGroupProblemLinks || []).reduce((n, ch) => n + ch.problemIds.length, 0);
  const removeLinks =
    (proposal.removeRelatedProblemIds || []).length +
    (proposal.removeGroupProblemLinks || []).reduce((n, ch) => n + ch.problemIds.length, 0);
  const linkParts: string[] = [];
  if (addLinks > 0) linkParts.push(`紐付け追加${addLinks}件`);
  if (removeLinks > 0) linkParts.push(`紐付け外し${removeLinks}件`);
  const linkSuffix = linkParts.length > 0 ? `＋${linkParts.join('・')}` : '';
  switch (proposal.kind) {
    case 'new-note': {
      const lineCount = proposalNewNoteContent(proposal)
        .split('\n')
        .filter((l) => l.trim() !== '').length;
      return `新規ノート${name}（${lineCount}行）${linkSuffix}`;
    }
    case 'edit': {
      const beforeCount = (proposal.before || '')
        .split('\n')
        .filter((l) => l.trim() !== '').length;
      return `${name}を書き換え（${beforeCount}行→${proposal.lines.length}行）${linkSuffix}`;
    }
    case 'link':
      return `${name}の紐付け変更（${linkParts.join('・') || '変更なし'}）`;
    case 'add-line':
    default: {
      const where = proposal.section ? `の「${proposal.section}」` : '';
      return `${name}${where}に${proposal.lines.length}行追加${linkSuffix}`;
    }
  }
}

/** new-note 提案から作るノートの本文 */
export function proposalNewNoteContent(proposal: MuseNoteProposal): string {
  if (proposal.content && proposal.content.trim()) return proposal.content;
  return (proposal.lines || []).join('\n');
}

/**
 * プレビュー用: 選んだ行を反映した後の本文全文を返す（v199〜）。
 * - new-note: 提案の本文そのもの（note は不要）
 * - add-line / edit: applyProposalToContent の結果。選んだ行が0件なら現在の本文のまま。
 * - edit が競合している（before が本文に無い）場合は null（呼び出し側で現在の本文＋注意書きを出す）
 */
export function previewProposalContent(
  proposal: MuseNoteProposal,
  note: CrossProblemNote | null,
  selectedLines: string[]
): string | null {
  if (proposal.kind === 'new-note') return proposalNewNoteContent(proposal);
  if (!note) return null;
  if (proposal.kind === 'link') return note.content || '';
  if (selectedLines.length === 0) return note.content || '';
  return applyProposalToContent(proposal, note, selectedLines);
}

/**
 * 自動反映の対象かどうか（v199〜）。
 * 書き込み許可（directWriteAllowed）が ON のノートへの pending 提案だけが対象で、
 * 新規ノート作成（new-note）は常に対象外（作成は本人の承認タップが必須）。
 * edit の競合（before が現在の本文に無い）も対象外で、未対応のまま手動審査に回す。
 */
export function shouldAutoApplyProposal(
  proposal: MuseNoteProposal,
  notes: CrossProblemNote[]
): boolean {
  if (proposal.status !== 'pending') return false;
  if (proposal.kind === 'new-note') return false;
  // link（紐付けだけ）も書き込み許可ノートでは自動反映する。削除も含む（v206〜、本人承認）
  const hasLines = (proposal.lines || []).length > 0;
  const hasLinkChanges =
    (proposal.addRelatedProblemIds || []).length > 0 ||
    (proposal.removeRelatedProblemIds || []).length > 0 ||
    (proposal.addGroupProblemLinks || []).length > 0 ||
    (proposal.removeGroupProblemLinks || []).length > 0;
  if (!hasLines && !hasLinkChanges) return false;
  const target = findProposalTargetNote(proposal, notes);
  if (!target || target.directWriteAllowed !== true) return false;
  if (isProposalConflicted(proposal, notes)) return false;
  return true;
}

/**
 * 本人の判断が要る承認待ち提案の件数（v365、ホーム「対応待ち」用）。
 * pending のうち、書き込み許可で自動反映される分（shouldAutoApplyProposal）は
 * 本人の作業ではないので数えない。新規ノート・競合・許可なしノートへの提案は数える。
 */
export function countPendingProposalsNeedingJudgment(
  proposals: MuseNoteProposal[] | undefined,
  notes: CrossProblemNote[]
): number {
  return (proposals || []).filter(
    (p) => p.status === 'pending' && !shouldAutoApplyProposal(p, notes)
  ).length;
}

/**
 * 関連問題の追加・削除を既存の紐付けへ反映する（v206〜）。
 * 追加は重複なく後ろへ、削除は取り除く。同じIDが両方にあれば削除が勝つ。
 * 既にその状態なら結果は変わらない（冪等）。
 */
export function applyRelatedProblemChanges(
  existing: string[] | undefined,
  add: string[] | undefined,
  remove: string[] | undefined
): string[] {
  const removeSet = new Set((remove || []).filter(Boolean));
  const out: string[] = [];
  for (const id of existing || []) {
    if (id && !removeSet.has(id) && !out.includes(id)) out.push(id);
  }
  for (const id of add || []) {
    if (id && !removeSet.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** 提案の関連問題追加を、既存の関連問題へ重複なくマージする（v205〜） */
export function mergeRelatedProblemIds(
  existing: string[] | undefined,
  add: string[] | undefined
): string[] {
  return applyRelatedProblemChanges(existing, add, undefined);
}

/** 実在する問題だけに絞ったグループ紐付け変更 */
export function filterGroupLinkChanges(
  changes: GroupProblemLinkChange[] | undefined,
  known: ReadonlySet<string> | null
): GroupProblemLinkChange[] {
  return (changes || [])
    .map((ch) => ({
      anchorText: ch.anchorText,
      problemIds: ch.problemIds.filter((id) => !known || known.has(id)),
    }))
    .filter((ch) => ch.problemIds.length > 0);
}

/** 自動反映1件分の計画（対象ノートID・反映後の本文・取り込む行） */
export interface AutoApplyPlan {
  proposal: MuseNoteProposal;
  noteId: string;
  nextContent: string;
  appliedLines: string[];
  /** 取り込み時にノートの関連問題へ追加する問題ID（v205〜） */
  addRelatedProblemIds: string[];
  /** 取り込み時に対象ノートの関連問題から外す問題ID（v206〜） */
  removeRelatedProblemIds: string[];
  /** この計画まで積み上げた後の関連問題（同じノートへの複数提案でも先の分が消えない） */
  nextRelatedProblemIds: string[];
  /** この計画まで積み上げた後のグループ紐付け（v321〜） */
  nextBulletGroupLinks: NoteBulletGroupLink[];
  /** この計画まで積み上げた後のコメント（対応提案の取り込みで対応済み化。v335〜） */
  nextNoteComments: NoteComment[];
  /** この計画まで積み上げた後の変更記録（v349〜） */
  nextRecentProposalChanges: NoteProposalChangeRecord[];
}

/**
 * 自動反映の計画をまとめて立てる（v199〜）。
 * 同じノートへの提案が複数ある場合に備え、作成順に1件ずつ「反映後の本文」を
 * 次の判定へ引き継ぎながら計算する（先の提案で入った行を、後の edit の
 * before として見つけられる）。既に applied/rejected の提案は計画に入らない
 * ため、再同期・複数端末でも二重に反映されることはない。
 */
export function planAutoApplyProposals(
  proposals: MuseNoteProposal[],
  notes: CrossProblemNote[],
  knownProblemIds?: ReadonlySet<string> | string[],
  now: string = new Date().toISOString()
): AutoApplyPlan[] {
  const known = knownProblemIds ? new Set(knownProblemIds) : null;
  const working = new Map<string, CrossProblemNote>(notes.map((n) => [n.id, n]));
  const ordered = [...proposals].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1
  );
  const plans: AutoApplyPlan[] = [];
  for (const proposal of ordered) {
    const currentNotes = Array.from(working.values());
    if (!shouldAutoApplyProposal(proposal, currentNotes)) continue;
    const target = findProposalTargetNote(proposal, currentNotes);
    if (!target) continue;
    // 存在しない問題IDは紐付けない（宙ぶらりんのリンクを作らない）
    const addIds = (proposal.addRelatedProblemIds || []).filter(
      (id) => !known || known.has(id)
    );
    const removeIds = (proposal.removeRelatedProblemIds || []).filter(
      (id) => !known || known.has(id)
    );
    const addGroupLinks = filterGroupLinkChanges(proposal.addGroupProblemLinks, known);
    const removeGroupLinks = filterGroupLinkChanges(proposal.removeGroupProblemLinks, known);
    // 紐付けだけの提案で、実在する変更が何も無ければ自動では閉じず未対応に残す
    if (
      (proposal.lines || []).length === 0 &&
      addIds.length === 0 &&
      removeIds.length === 0 &&
      addGroupLinks.length === 0 &&
      removeGroupLinks.length === 0
    ) {
      continue;
    }
    const nextContent = applyProposalToContent(proposal, target, proposal.lines);
    if (nextContent == null) continue;
    const nextRelatedProblemIds = applyRelatedProblemChanges(
      target.relatedProblemIds,
      addIds,
      removeIds
    );
    const nextBulletGroupLinks = applyGroupProblemLinkChanges(
      target.bulletGroupLinks,
      nextContent,
      addGroupLinks,
      removeGroupLinks,
      { proposalId: proposal.id }
    );
    const nextNoteComments = resolveNoteComments(
      target.noteComments,
      proposalNoteCommentIds(proposal),
      now,
      buildProposalResolution(proposal, proposal.lines, now)
    );
    const nextRecentProposalChanges = appendNoteProposalChange(
      target.recentProposalChanges,
      buildProposalChangeRecord(proposal, proposal.lines, now)
    );
    working.set(target.id, {
      ...target,
      content: nextContent,
      relatedProblemIds: nextRelatedProblemIds,
      bulletGroupLinks: nextBulletGroupLinks,
      noteComments: nextNoteComments,
      recentProposalChanges: nextRecentProposalChanges,
    });
    plans.push({
      proposal,
      noteId: target.id,
      nextContent,
      appliedLines: [...proposal.lines],
      addRelatedProblemIds: addIds,
      removeRelatedProblemIds: removeIds,
      nextRelatedProblemIds,
      nextBulletGroupLinks,
      nextNoteComments,
      nextRecentProposalChanges,
    });
  }
  return plans;
}

/** 提案の内訳（確認表示用）。修正は edit、行の追加は add-line */
export interface ProposalKindCounts {
  total: number;
  newNote: number;
  edit: number;
  addLine: number;
  link: number;
}

export function countProposalsByKind(proposals: MuseNoteProposal[]): ProposalKindCounts {
  const counts: ProposalKindCounts = { total: proposals.length, newNote: 0, edit: 0, addLine: 0, link: 0 };
  for (const p of proposals) {
    if (p.kind === 'new-note') counts.newNote += 1;
    else if (p.kind === 'edit') counts.edit += 1;
    else if (p.kind === 'link') counts.link += 1;
    else counts.addLine += 1;
  }
  return counts;
}

/** 一括取り込み時に1件ごとに尊重する選択（未指定なら全行・全紐付け） */
export interface BulkApplySelection {
  selectedLines: string[];
  addRelatedProblemIds: string[];
  removeRelatedProblemIds: string[];
  addGroupProblemLinks?: GroupProblemLinkChange[];
  removeGroupProblemLinks?: GroupProblemLinkChange[];
}

export interface BulkAppliedProposal {
  proposal: MuseNoteProposal;
  appliedLines: string[];
  /** 既存ノートへの反映先ID。新規ノート作成の場合は null（作成後に呼び出し側が埋める） */
  targetNoteId: string | null;
  /** 新規ノート作成分だけ入る */
  newNote?: {
    title: string;
    content: string;
    relatedProblemIds: string[];
    bulletGroupLinks: NoteBulletGroupLink[];
    recentProposalChanges: NoteProposalChangeRecord[];
  };
}

export interface BulkApplyPlan {
  applied: BulkAppliedProposal[];
  /** 反映後の既存ノート（同じノートへの複数提案は積み上げ済みの最終形を1件だけ） */
  noteUpdates: CrossProblemNote[];
  /** 競合していて一括では取り込めず残る提案 */
  conflicted: MuseNoteProposal[];
  /** 入れる行も紐付け変更も無く残る提案（選択を全部外した等） */
  skipped: MuseNoteProposal[];
}

/**
 * 一括取り込みの計画（v234〜）。
 * 審査待ち提案を作成順に1件ずつ「反映後の本文」を次の判定へ引き継ぎながら計算する
 * （自動反映の planAutoApplyProposals と同じ積み上げ方）。同じノートへの複数提案でも
 * 先の反映が消えず、競合判定も積み上げ後の本文に対して行う。
 * 競合している提案は取り込まず conflicted に残し、入れるものが無い提案は skipped に残す。
 * 新規ノート作成（new-note）も対象に含める。保存・同期には触らない。
 */
export function planBulkApplyProposals(
  proposals: MuseNoteProposal[],
  notes: CrossProblemNote[],
  knownProblemIds?: ReadonlySet<string> | string[],
  selections?: Record<string, BulkApplySelection>,
  now: string = new Date().toISOString()
): BulkApplyPlan {
  const known = knownProblemIds ? new Set(knownProblemIds) : null;
  const working = new Map<string, CrossProblemNote>(notes.map((n) => [n.id, n]));
  const changedNoteIds = new Set<string>();
  const ordered = [...proposals]
    .filter((p) => p.status === 'pending')
    .sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1
    );
  const applied: BulkAppliedProposal[] = [];
  const conflicted: MuseNoteProposal[] = [];
  const skipped: MuseNoteProposal[] = [];
  for (const proposal of ordered) {
    const selection = selections?.[proposal.id];
    const selectedLines = selection ? selection.selectedLines : [...proposal.lines];
    const addIds = (selection ? selection.addRelatedProblemIds : proposal.addRelatedProblemIds || []).filter(
      (id) => !known || known.has(id)
    );
    const removeIds = (
      selection ? selection.removeRelatedProblemIds : proposal.removeRelatedProblemIds || []
    ).filter((id) => !known || known.has(id));
    const addGroupLinks = filterGroupLinkChanges(
      selection ? selection.addGroupProblemLinks : proposal.addGroupProblemLinks,
      known
    );
    const removeGroupLinks = filterGroupLinkChanges(
      selection ? selection.removeGroupProblemLinks : proposal.removeGroupProblemLinks,
      known
    );
    if (proposal.kind === 'new-note') {
      const newContent = proposalNewNoteContent(proposal);
      applied.push({
        proposal,
        appliedLines: selectedLines,
        targetNoteId: null,
        newNote: {
          title: proposal.targetTitle,
          content: newContent,
          relatedProblemIds: applyRelatedProblemChanges([], addIds, removeIds),
          bulletGroupLinks: applyGroupProblemLinkChanges(
            [],
            newContent,
            addGroupLinks,
            removeGroupLinks,
            { proposalId: proposal.id }
          ),
          recentProposalChanges: [
            buildProposalChangeRecord(proposal, selectedLines, now),
          ],
        },
      });
      continue;
    }
    const currentNotes = Array.from(working.values());
    if (isProposalConflicted(proposal, currentNotes)) {
      conflicted.push(proposal);
      continue;
    }
    if (
      selectedLines.length === 0 &&
      addIds.length === 0 &&
      removeIds.length === 0 &&
      addGroupLinks.length === 0 &&
      removeGroupLinks.length === 0
    ) {
      skipped.push(proposal);
      continue;
    }
    const target = findProposalTargetNote(proposal, currentNotes);
    if (!target) {
      conflicted.push(proposal);
      continue;
    }
    const nextContent = applyProposalToContent(proposal, target, selectedLines);
    if (nextContent == null) {
      conflicted.push(proposal);
      continue;
    }
    working.set(target.id, {
      ...target,
      content: nextContent,
      relatedProblemIds: applyRelatedProblemChanges(target.relatedProblemIds, addIds, removeIds),
      bulletGroupLinks: applyGroupProblemLinkChanges(
        target.bulletGroupLinks,
        nextContent,
        addGroupLinks,
        removeGroupLinks,
        { proposalId: proposal.id }
      ),
      noteComments: resolveNoteComments(
        target.noteComments,
        proposalNoteCommentIds(proposal),
        now,
        buildProposalResolution(proposal, selectedLines, now)
      ),
      recentProposalChanges: appendNoteProposalChange(
        target.recentProposalChanges,
        buildProposalChangeRecord(proposal, selectedLines, now)
      ),
    });
    changedNoteIds.add(target.id);
    applied.push({ proposal, appliedLines: selectedLines, targetNoteId: target.id });
  }
  return {
    applied,
    noteUpdates: Array.from(changedNoteIds)
      .map((id) => working.get(id))
      .filter((n): n is CrossProblemNote => !!n),
    conflicted,
    skipped,
  };
}

/** 受信箱の絞り込み（v235〜）。'all' は絞らない */
export interface ProposalFilter {
  kind: MuseNoteProposalKind | 'all';
  proposer: string | 'all';
}

/**
 * 種類・提案者で提案を絞る（v235〜）。審査待ち一覧と一括判断の対象は
 * この結果だけを使い、履歴には影響しない（履歴は呼び出し側で分ける）。
 */
export function filterProposals(
  proposals: MuseNoteProposal[],
  filter: ProposalFilter
): MuseNoteProposal[] {
  return proposals.filter(
    (p) =>
      (filter.kind === 'all' || p.kind === filter.kind) &&
      (filter.proposer === 'all' || p.proposer === filter.proposer)
  );
}

/**
 * 提案者の一覧と件数（v235〜）。提案データの proposer 表記そのままを
 * 件数の多い順（同数は名前順）で返す。新しい提案者が増えれば自動で追随する。
 */
export function listProposalProposers(
  proposals: MuseNoteProposal[]
): { proposer: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of proposals) {
    counts.set(p.proposer, (counts.get(p.proposer) ?? 0) + 1);
  }
  return Array.from(counts, ([proposer, count]) => ({ proposer, count })).sort(
    (a, b) => b.count - a.count || a.proposer.localeCompare(b.proposer, 'ja')
  );
}
