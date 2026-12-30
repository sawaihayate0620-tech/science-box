import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createEmptyMusePatrolDoc,
  isInboxKindSeen,
  createMusePatrolId,
  loadMusePatrol,
  musePatrolDocsEqual,
  sanitizeMusePatrolDoc,
  saveMusePatrol,
  PATROL_HEALTH_LOG_LIMIT,
  type MusePatrolAuthor,
  type MusePatrolCommentRelated,
  type MusePatrolDoc,
  type MusePatrolHealthLog,
  type MuseInboxKind,
  type MuseExplanationInboxItem,
} from '../lib/musePatrol';
import { issueDraftTitleWithPrefix } from '../lib/patrolExtras';
import { MUSE_PATROL_STORAGE_KEY } from '../lib/musePatrol';
import { useDexieHydration } from './useDexieHydration';

export interface UseMusePatrolOptions {
  onSaved?: () => void;
}

/**
 * Muse 巡回の書き込み（ミスノート＋記録への短評）の状態管理。
 * localStorage に保存し、変更時は onSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の muse_patrol.json 経由（useGistSync / App が受け渡す）。
 * 書き手は原則として巡回専用アカウントの Muse だが、ユーザーの端末でも
 * 同じ画面から追記・削除できる（削除は墓標で他端末へ伝わる）。
 */
export function useMusePatrol(options?: UseMusePatrolOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [doc, setDoc] = useState<MusePatrolDoc | null>(() => loadMusePatrol());

  // v277: Dexie移行が確定したら新側の内容へ追随する
  useDexieHydration(MUSE_PATROL_STORAGE_KEY, (json) => {
    try {
      const next = sanitizeMusePatrolDoc(JSON.parse(json));
      setDoc((prev) => (prev && musePatrolDocsEqual(prev, next) ? prev : next));
    } catch {
      /* 壊れたJSONは無視して現状維持 */
    }
  });

  useEffect(() => {
    saveMusePatrol(doc);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [doc]);

  /** 変更を加えた新しいドキュメントを作る共通処理（版と更新日時を進める） */
  const mutate = useCallback((fn: (draft: MusePatrolDoc, now: string) => MusePatrolDoc) => {
    const now = new Date().toISOString();
    setDoc((prev) => {
      const base = prev ?? createEmptyMusePatrolDoc(now);
      const next = fn({ ...base }, now);
      return { ...next, versionId: createMusePatrolId('mpv', now), updatedAt: now };
    });
  }, []);

  /** 日記エントリを追加する */
  const addEntry = useCallback(
    (body: string, author: MusePatrolAuthor = 'muse') => {
      const text = (body || '').trim();
      if (!text) return;
      mutate((draft, now) => ({
        ...draft,
        entries: [
          ...draft.entries,
          { id: createMusePatrolId('mpe', now), createdAt: now, body: text, author },
        ],
      }));
    },
    [mutate]
  );

  /** パターン一覧を丸ごと差し替える（生きたリストの更新） */
  const setPatternsText = useCallback(
    (text: string) => {
      mutate((draft, now) => ({ ...draft, patternsText: text || '', patternsUpdatedAt: now }));
    },
    [mutate]
  );

  /** 巡回手順書の内蔵版を丸ごと差し替える（版番号を +1 する） */
  const setInstructionsText = useCallback(
    (text: string) => {
      const body = (text || '').trim();
      if (!body) return;
      mutate((draft, now) => ({
        ...draft,
        instructionsText: body,
        instructionsVersion: (draft.instructionsVersion || 0) + 1,
        instructionsUpdatedAt: now,
      }));
    },
    [mutate]
  );

  /**
   * 記録への短評を追加する。
   * problem を渡すとその問題への短評、渡さなければ「回全体への一言」になる。
   */
  const addRecordComment = useCallback(
    (
      recordId: string,
      body: string,
      author: MusePatrolAuthor = 'muse',
      problem?: { problemId: string; problemTitle?: string },
      related?: MusePatrolCommentRelated[]
    ) => {
      const text = (body || '').trim();
      if (!recordId || !text) return;
      mutate((draft, now) => ({
        ...draft,
        recordComments: [
          ...draft.recordComments,
          {
            id: createMusePatrolId('mpc', now),
            recordId,
            createdAt: now,
            body: text,
            author,
            ...(problem?.problemId
              ? { problemId: problem.problemId, problemTitle: problem.problemTitle || '' }
              : {}),
            ...(related && related.length > 0 ? { related } : {}),
          },
        ],
      }));
    },
    [mutate]
  );

  /** ミス記録への書き込み（問題ごと）を追加する */
  const addProblemNote = useCallback(
    (problemId: string, body: string, author: MusePatrolAuthor = 'muse', problemTitle?: string, anchor?: { explanationSectionTitle?: string; explanationQuote?: string }) => {
      const text = (body || '').trim();
      if (!problemId || !text) return;
      mutate((draft, now) => ({
        ...draft,
        problemNotes: [
          ...draft.problemNotes,
          {
            id: createMusePatrolId('mpn', now),
            problemId,
            ...(problemTitle ? { problemTitle } : {}),
            createdAt: now,
            body: text,
            author,
            ...(anchor?.explanationSectionTitle
              ? { explanationSectionTitle: anchor.explanationSectionTitle }
              : {}),
            ...(anchor?.explanationQuote
              ? { explanationQuote: anchor.explanationQuote }
              : {}),
          },
        ],
      }));
    },
    [mutate]
  );

  /** Museとのトークに発言を追加する */
  const addTalkMessage = useCallback(
    (
      body: string,
      author: MusePatrolAuthor = 'user',
      problem?: { problemId: string; problemTitle?: string }
    ) => {
      const text = (body || '').trim();
      if (!text) return;
      mutate((draft, now) => ({
        ...draft,
        talkMessages: [
          ...draft.talkMessages,
          {
            id: createMusePatrolId('mpt', now),
            createdAt: now,
            body: text,
            author,
            ...(problem?.problemId
              ? { problemId: problem.problemId, problemTitle: problem.problemTitle || '' }
              : {}),
          },
        ],
      }));
    },
    [mutate]
  );

  /**
   * 受信箱の種類を既読にする（v208〜。同期され他端末でも既読になる）。
   * 既読済みなら何も変えない（v291: 時刻を進めるだけでも版が進んで
   * 自動同期が発火し、無駄な送信になっていた）。
   */
  const markInboxSeen = useCallback(
    (kind: MuseInboxKind) => {
      setDoc((prev) => {
        if (prev && isInboxKindSeen(prev, kind)) return prev;
        const now = new Date().toISOString();
        const base = prev ?? createEmptyMusePatrolDoc(now);
        return {
          ...base,
          inboxSeenAt: { ...(base.inboxSeenAt || {}), [kind]: now },
          versionId: createMusePatrolId('mpv', now),
          updatedAt: now,
        };
      });
    },
    []
  );

  /** ホームの「Museからの新着」カードを既読にする（v287〜。同期され他端末でも消える） */
  const markHomeNewArrivalSeen = useCallback(() => {
    mutate((draft, now) => ({ ...draft, homeNewArrivalSeenAt: now }));
  }, [mutate]);

  /** 受信箱の既読基準が未設定の種類を今で初期化する（導入直後の未読洪水を防ぐ） */
  const ensureInboxBaseline = useCallback(() => {
    setDoc((prev) => {
      if (!prev) return prev;
      const kinds: MuseInboxKind[] = ['comments', 'entries', 'talk', 'proposals', 'recommendations', 'sideMemo', 'explanations'];
      if (kinds.every((k) => prev.inboxSeenAt?.[k])) return prev;
      const now = new Date().toISOString();
      const inboxSeenAt = { ...(prev.inboxSeenAt || {}) };
      for (const k of kinds) if (!inboxSeenAt[k]) inboxSeenAt[k] = now;
      return {
        ...prev,
        inboxSeenAt,
        versionId: createMusePatrolId('mpv', now),
        updatedAt: now,
      };
    });
  }, []);

  /** トークの発言を1件削除する（墓標を立てる） */
  const deleteTalkMessage = useCallback(
    (messageId: string) => {
      if (!messageId) return;
      mutate((draft) => ({
        ...draft,
        talkMessages: draft.talkMessages.filter((m) => m.id !== messageId),
        deletedTalkMessageIds: Array.from(new Set([...draft.deletedTalkMessageIds, messageId])),
      }));
    },
    [mutate]
  );

  /** ミス記録への書き込みを1件削除する（墓標を立てる） */
  const deleteProblemNote = useCallback(
    (noteId: string) => {
      if (!noteId) return;
      mutate((draft) => ({
        ...draft,
        problemNotes: draft.problemNotes.filter((n) => n.id !== noteId),
        deletedProblemNoteIds: Array.from(new Set([...draft.deletedProblemNoteIds, noteId])),
      }));
    },
    [mutate]
  );

  /** 次のおすすめを丸ごと差し替える（巡回ごとの入れ替え。最大5件） */
  const setRecommendations = useCallback(
    (
      recs: Array<{
        problemId: string;
        problemTitle: string;
        displayTitle?: string;
        reason: string;
        kind: 'weakness' | 'similar';
        related?: Array<{ problemId: string; problemTitle: string; note: string }>;
      }>
    ) => {
      const cleaned = (recs || [])
        .filter((r) => r && r.problemId)
        .slice(0, 5)
        .map((r) => ({
          problemId: r.problemId,
          problemTitle: r.problemTitle || '',
          ...((r.displayTitle || '').trim() ? { displayTitle: (r.displayTitle as string).trim() } : {}),
          reason: (r.reason || '').trim(),
          kind: r.kind === 'similar' ? ('similar' as const) : ('weakness' as const),
          ...((r.related || []).filter((x) => x && x.problemId).length > 0
            ? {
                related: (r.related || [])
                  .filter((x) => x && x.problemId)
                  .slice(0, 5)
                  .map((x) => ({
                    problemId: x.problemId,
                    problemTitle: x.problemTitle || '',
                    note: (x.note || '').trim(),
                  })),
              }
            : {}),
          createdAt: new Date().toISOString(),
        }));
      mutate((draft, now) => ({
        ...draft,
        recommendations: cleaned.map((r) => ({ ...r, createdAt: now })),
        recommendationsUpdatedAt: now,
      }));
    },
    [mutate]
  );

  /** エントリ・短評への返信を追加する */
  const addReply = useCallback(
    (
      targetType: 'entry' | 'comment' | 'problemNote',
      targetId: string,
      body: string,
      author: MusePatrolAuthor,
      quote?: string
    ) => {
      const text = (body || '').trim();
      if (!targetId || !text) return;
      const q = (quote || '').trim();
      mutate((draft, now) => ({
        ...draft,
        replies: [
          ...draft.replies,
          {
            id: createMusePatrolId('mpr', now),
            targetType,
            targetId,
            author,
            createdAt: now,
            body: text,
            ...(q ? { quote: q } : {}),
          },
        ],
      }));
    },
    [mutate]
  );

  /** 返信を1件削除する（墓標を立てる） */
  const deleteReply = useCallback(
    (replyId: string) => {
      if (!replyId) return;
      mutate((draft) => ({
        ...draft,
        replies: draft.replies.filter((r) => r.id !== replyId),
        deletedReplyIds: Array.from(new Set([...draft.deletedReplyIds, replyId])),
      }));
    },
    [mutate]
  );

  /** 日記エントリを1件削除する（墓標を立てる） */
  const deleteEntry = useCallback(
    (entryId: string) => {
      if (!entryId) return;
      mutate((draft) => ({
        ...draft,
        entries: draft.entries.filter((e) => e.id !== entryId),
        deletedEntryIds: Array.from(new Set([...draft.deletedEntryIds, entryId])),
      }));
    },
    [mutate]
  );

  /** 短評を1件削除する（墓標を立てる） */
  const deleteComment = useCallback(
    (commentId: string) => {
      if (!commentId) return;
      mutate((draft) => ({
        ...draft,
        recordComments: draft.recordComments.filter((c) => c.id !== commentId),
        deletedCommentIds: Array.from(new Set([...draft.deletedCommentIds, commentId])),
      }));
    },
    [mutate]
  );

  /**
   * 巡回の完了を記録する: 見た印を「見た中で一番新しい記録の createdAt」まで
   * 進め、最終巡回日時を今にする。seenRecordAt が空なら印は進めない。
   */
  const markPatrolDone = useCallback(
    (seenRecordAt: string | null) => {
      mutate((draft, now) => ({
        ...draft,
        lastSeenRecordAt:
          seenRecordAt && (!draft.lastSeenRecordAt || seenRecordAt > draft.lastSeenRecordAt)
            ? seenRecordAt
            : draft.lastSeenRecordAt,
        lastPatrolAt: now,
      }));
    },
    [mutate]
  );

  /** Issue下書きを追加する（タイトルには「[巡回AI] 」を自動付与。v127〜） */
  const addIssueDraft = useCallback(
    (
      draft: { title: string; scene: string; repro: string; expected: string },
      author: MusePatrolAuthor = 'muse'
    ) => {
      const title = issueDraftTitleWithPrefix(draft.title || '');
      if (!title) return;
      mutate((draftDoc, now) => ({
        ...draftDoc,
        issueDrafts: [
          ...(draftDoc.issueDrafts || []),
          {
            id: createMusePatrolId('mpd', now),
            createdAt: now,
            author,
            title,
            scene: (draft.scene || '').trim(),
            repro: (draft.repro || '').trim(),
            expected: (draft.expected || '').trim(),
          },
        ],
      }));
    },
    [mutate]
  );

  /** Issue下書きを1件削除する（墓標を立てる） */
  const deleteIssueDraft = useCallback(
    (draftId: string) => {
      if (!draftId) return;
      mutate((draft) => ({
        ...draft,
        issueDrafts: (draft.issueDrafts || []).filter((d) => d.id !== draftId),
        deletedIssueDraftIds: Array.from(
          new Set([...(draft.deletedIssueDraftIds || []), draftId])
        ),
      }));
    },
    [mutate]
  );

  /**
   * 巡回ヘルスチェックを1件追加する（異常があった回だけ・呼び出し側で判定する。v127〜）。
   * 保持は最新20件まで。
   */
  const addPatrolHealthLog = useCallback(
    (log: Omit<MusePatrolHealthLog, 'id' | 'createdAt'>) => {
      mutate((draft, now) => ({
        ...draft,
        patrolHealthLogs: [
          ...(draft.patrolHealthLogs || []),
          { ...log, id: createMusePatrolId('mph', now), createdAt: now },
        ].slice(-PATROL_HEALTH_LOG_LIMIT),
      }));
    },
    [mutate]
  );

  /**
   * ノート提案の審査状態を変える（v197〜）。
   * applied の時は取り込んだ行とノートIDも一緒に残す（巡回が後から見られる）。
   */
  const setNoteProposalStatus = useCallback(
    (
      proposalId: string,
      status: 'applied' | 'rejected',
      extra?: { appliedLines?: string[]; appliedNoteId?: string; appliedAutomatically?: boolean }
    ) => {
      if (!proposalId) return;
      mutate((draft, now) => ({
        ...draft,
        noteProposals: (draft.noteProposals || []).map((p) =>
          p.id === proposalId
            ? {
                ...p,
                status,
                statusUpdatedAt: now,
                ...(status === 'applied'
                  ? {
                      appliedAt: now,
                      ...(extra?.appliedLines ? { appliedLines: extra.appliedLines } : {}),
                      ...(extra?.appliedNoteId ? { appliedNoteId: extra.appliedNoteId } : {}),
                      ...(extra?.appliedAutomatically ? { appliedAutomatically: true } : {}),
                    }
                  : {}),
              }
            : p
        ),
      }));
    },
    [mutate]
  );

  /**
   * 解説の取り込み箱の審査状態をまとめて書き戻す（v238〜）。
   * 自動取り込み・確認待ち・エラー・本人の判断の結果を、書き手が
   * 後から確認できるよう status と付随情報で残す。
   */
  const setExplanationInboxStatuses = useCallback(
    (
      updates: Array<{
        id: string;
        status: 'applied' | 'duplicate' | 'error' | 'rejected';
        appliedProblemId?: string;
        duplicateProblemId?: string;
        duplicateTitle?: string;
        errorReason?: string;
      }>
    ) => {
      if (!updates || updates.length === 0) return;
      const byId = new Map(updates.map((u) => [u.id, u]));
      mutate((draft, now) => ({
        ...draft,
        explanationInbox: (draft.explanationInbox || []).map((item) => {
          const u = byId.get(item.id);
          if (!u) return item;
          return {
            ...item,
            status: u.status,
            statusUpdatedAt: now,
            ...(u.status === 'applied'
              ? {
                  appliedAt: now,
                  ...(u.appliedProblemId ? { appliedProblemId: u.appliedProblemId } : {}),
                }
              : {}),
            ...(u.duplicateProblemId ? { duplicateProblemId: u.duplicateProblemId } : {}),
            ...(u.duplicateTitle ? { duplicateTitle: u.duplicateTitle } : {}),
            ...(u.errorReason ? { errorReason: u.errorReason } : {}),
          };
        }),
      }));
    },
    [mutate]
  );

  /**
   * 解説の取り込み箱へ1件積む（v295・API生成分）。
   * 同じ id が既にあれば何もしない。積んだ後は App 側の自動取り込みが
   * pending を拾って、重複確認・形式チェック・自動取り込みを行う。
   */
  const addExplanationInboxItem = useCallback(
    (item: MuseExplanationInboxItem) => {
      mutate((draft) => {
        if ((draft.explanationInbox || []).some((i) => i.id === item.id)) {
          return draft;
        }
        return {
          ...draft,
          explanationInbox: [...(draft.explanationInbox || []), item],
        };
      });
    },
    [mutate]
  );

  /** Gist マージ結果など、外部から届いたドキュメントで置き換える */
  const replaceDoc = useCallback((next: MusePatrolDoc | null) => {
    setDoc((prev) => {
      const cleaned = sanitizeMusePatrolDoc(next ?? null);
      // 取り込み判定は中身全体の比較（v128）。旧判定は版印と一部の件数だけで、
      // 返信だけが増えた差分を「変更なし」と誤判定して捨てていた
      return musePatrolDocsEqual(prev, cleaned) ? prev : cleaned;
    });
  }, []);

  return {
    doc,
    addEntry,
    setPatternsText,
    setInstructionsText,
    addRecordComment,
    addProblemNote,
    deleteProblemNote,
    addTalkMessage,
    deleteTalkMessage,
    setRecommendations,
    addReply,
    deleteEntry,
    deleteComment,
    deleteReply,
    markPatrolDone,
    addIssueDraft,
    deleteIssueDraft,
    addPatrolHealthLog,
    setNoteProposalStatus,
    setExplanationInboxStatuses,
    addExplanationInboxItem,
    markInboxSeen,
    markHomeNewArrivalSeen,
    ensureInboxBaseline,
    replaceDoc,
  };
}
