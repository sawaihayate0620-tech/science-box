import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createAgentId,
  createEmptyAgentInboxDoc,
  loadAgentInbox,
  loadAgentTasks,
  pruneAgentProposals,
  sanitizeAgentInboxDoc,
  sanitizeAgentTasksDoc,
  saveAgentInbox,
  saveAgentTasks,
  type AgentInboxDoc,
  type AgentProposal,
  type AgentProposalStatus,
  type AgentTasksDoc,
} from '../lib/agentInbox';

export interface UseAgentInboxOptions {
  onSaved?: () => void;
}

/**
 * エージェント用受け口（提案）とタスク箱の状態管理（v368〜）。
 * localStorage に保存し、変更時は onSaved（自動同期の発火）に通知する。
 * 端末間共有は agent_inbox.json / agent_tasks.json 経由。
 * 提案の審査状態を進めるのはアプリ側（本人の承認・却下）だけ。
 */
export function useAgentInbox(options?: UseAgentInboxOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [inboxDoc, setInboxDoc] = useState<AgentInboxDoc | null>(() => loadAgentInbox());
  const [tasksDoc, setTasksDoc] = useState<AgentTasksDoc | null>(() => loadAgentTasks());

  useEffect(() => {
    saveAgentInbox(inboxDoc);
    if (isInitialMount.current) return;
    onSavedRef.current?.();
  }, [inboxDoc]);

  useEffect(() => {
    saveAgentTasks(tasksDoc);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [tasksDoc]);

  /** 提案の審査状態を進める（承認反映・却下・重複・エラー） */
  const setProposalStatus = useCallback(
    (
      proposalId: string,
      status: AgentProposalStatus,
      extra?: Partial<
        Pick<
          AgentProposal,
          'appliedProblemId' | 'appliedNoteId' | 'duplicateProblemId' | 'duplicateTitle' | 'errorReason'
        >
      >
    ) => {
      const now = new Date().toISOString();
      setInboxDoc((prev) => {
        const base = prev ?? createEmptyAgentInboxDoc(now);
        if (!base.proposals.some((p) => p.id === proposalId)) return prev;
        const proposals = base.proposals.map((p) =>
          p.id === proposalId
            ? {
                ...p,
                status,
                statusUpdatedAt: now,
                ...(status === 'applied' ? { appliedAt: now } : {}),
                ...(extra || {}),
              }
            : p
        );
        const pruned = pruneAgentProposals(proposals, base.prunedProposalIds);
        return {
          ...base,
          ...pruned,
          versionId: createAgentId('aiv', now),
          updatedAt: now,
        };
      });
    },
    []
  );

  /** アプリ内で生まれた候補（論述キーワード履歴など）を候補箱へ入れる。同じID・指紋は増やさない。 */
  const addProposals = useCallback((incoming: AgentProposal[]) => {
    if (!incoming.length) return;
    const now = new Date().toISOString();
    setInboxDoc((prev) => {
      const base = prev ?? createEmptyAgentInboxDoc(now);
      const ids = new Set(base.proposals.map((p) => p.id));
      const fingerprints = new Set(
        base.proposals.filter((p) => p.unitFingerprint).map((p) => p.unitFingerprint as string),
      );
      const fresh = incoming.filter((p) =>
        !ids.has(p.id) && !(p.unitFingerprint && fingerprints.has(p.unitFingerprint)));
      if (!fresh.length) return prev;
      const pruned = pruneAgentProposals([...base.proposals, ...fresh], base.prunedProposalIds);
      return { ...base, ...pruned, versionId: createAgentId('aiv', now), updatedAt: now };
    });
  }, []);

  /** 同期マージ結果など、外部から届いた提案ドキュメントで置き換える */
  const replaceInboxDoc = useCallback((next: AgentInboxDoc | null) => {
    setInboxDoc((prev) => {
      const cleaned = sanitizeAgentInboxDoc(next ?? null);
      const sig = (d: AgentInboxDoc | null) =>
        d
          ? `${d.versionId}@${d.updatedAt}#${d.proposals.map((p) => `${p.id}:${p.status}`).join(',')}`
          : '';
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  /** 同期マージ結果など、外部から届いたタスク箱で置き換える */
  const replaceTasksDoc = useCallback((next: AgentTasksDoc | null) => {
    setTasksDoc((prev) => {
      const cleaned = sanitizeAgentTasksDoc(next ?? null);
      const sig = (d: AgentTasksDoc | null) =>
        d
          ? `${d.versionId}@${d.updatedAt}#${d.tasks.map((t) => `${t.id}:${t.status}`).join(',')}`
          : '';
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  /** タスク箱の突き合わせ結果を入れる（変化なしの時は呼ばない想定） */
  const setTasks = useCallback((next: AgentTasksDoc) => {
    setTasksDoc(next);
  }, []);

  return {
    inboxDoc,
    tasksDoc,
    setProposalStatus,
    addProposals,
    replaceInboxDoc,
    replaceTasksDoc,
    setTasks,
  };
}
