/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  CrossProblemNote, 
  MathProblem, 
  ChatMessage, 
  FilePayload,
  CreateHeuristicCardInput,
  UpdateHeuristicRuleCardInput,
  HeuristicRuleCard
} from '../types';
import { 
  loadCrossNotes, 
  saveCrossNotes, 
  INITIAL_CROSS_NOTES,
  addCardToCrossNote,
  updateCardInCrossNote,
  deleteCardFromCrossNote
} from '../lib/crossNoteStorage';
import { formatAsMarkdownQuote } from '../lib/selectionQuoteUtils';
import { parseProblemFields, serializeProblemFields } from '../lib/tagUtils';
import { createIfThenNoteFromProblem } from '../lib/principleExtractor';
import { applyApprovedNoteFieldGroups } from '../lib/noteFieldGroups';
import { recordLocalDeletedCrossNoteId, recordLocalDeletedHeuristicCardId, recordLocalDeletedChatMessage, recordLocalDeletedChatMessages } from '../lib/deletedIds';

interface UseCrossNotesOptions {
  problems: MathProblem[];
  activeProblem: MathProblem | null;
  onNavigateToCrossNotes?: () => void;
  onCrossNotesSaved?: (notes: CrossProblemNote[]) => void;
}

export function useCrossNotes({
  problems,
  activeProblem,
  onNavigateToCrossNotes,
  onCrossNotesSaved,
}: UseCrossNotesOptions) {
  const [crossNotes, setCrossNotes] = useState<CrossProblemNote[]>([]);
  const [activeCrossNoteId, setActiveCrossNoteId] = useState<string | null>(null);
  // 最新の一覧の写し（まとめて保存する時に土台にする）
  const crossNotesRef = useRef<CrossProblemNote[]>([]);
  useEffect(() => {
    crossNotesRef.current = crossNotes;
  }, [crossNotes]);
  // 保存の直列化（v348〜）: 複数の保存が並行すると、古い途中状態の保存が
  // 後から終わって新しい状態を上書きすることがあった。必ず順番に書く。
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  // Helper to persist to IndexedDB and trigger auto-sync callback.
  // 戻り値は保存できたかどうか（提案の取り込み済み判定はこれを待つ。v348〜）
  const persistAndNotify = (nextNotes: CrossProblemNote[]): Promise<boolean> => {
    onCrossNotesSaved?.(nextNotes);
    const run = () => saveCrossNotes(nextNotes);
    const result = saveQueueRef.current.then(run, run);
    saveQueueRef.current = result.catch(() => undefined);
    return result.then(
      (ok) => ok !== false,
      (err) => {
        console.error(err);
        return false;
      }
    );
  };

  /**
   * 複数ノートの更新と新規作成を、状態更新1回・保存1回でまとめて行う（v348〜）。
   * 提案の自動反映・一括取り込みなど、途中の状態を保存しないための入口。
   * creations は先頭へこの順番で積む。戻り値は保存できたかどうか。
   */
  const handleSaveCrossNotesBatch = (
    updates: CrossProblemNote[],
    creations: CrossProblemNote[] = []
  ): Promise<boolean> => {
    if (updates.length === 0 && creations.length === 0) return Promise.resolve(true);
    const updateById = new Map(updates.map((n) => [n.id, n]));
    const base = crossNotesRef.current;
    const next = [
      ...creations,
      ...base.map((n) => updateById.get(n.id) ?? n),
      // 土台に無い更新は新規として後ろに足す（取りこぼし防止）
      ...updates.filter((n) => !base.some((b) => b.id === n.id)),
    ];
    crossNotesRef.current = next;
    setCrossNotes(next);
    return persistAndNotify(next);
  };

  // Safe setter for cloud merged notes (avoids re-uploading freshly received notes)
  const saveCloudMergedCrossNotes = (merged: CrossProblemNote[]) => {
    // 承認済みフォルダ分類の移行（v318）: 未設定分に書き込んだ時だけ
    // 通常の保存・同期で伝播させる。変更が無ければ再送しない。
    const migrated = applyApprovedNoteFieldGroups(merged);
    setCrossNotes(migrated.notes);
    if (migrated.changed) {
      persistAndNotify(migrated.notes);
    } else {
      saveCrossNotes(merged).catch(console.error);
    }
  };

  // Initial load from IndexedDB on mount
  useEffect(() => {
    let isCancelled = false;

    loadCrossNotes()
      .then((loaded) => {
        if (!isCancelled && loaded && loaded.length > 0) {
          // 承認済みフォルダ分類の移行（v318）: 未設定分に明示指定を
          // 書き込み、通常の保存・同期で伝播させる（冪等）。
          const migrated = applyApprovedNoteFieldGroups(loaded);
          setCrossNotes(migrated.notes);
          if (migrated.changed) persistAndNotify(migrated.notes);
          setActiveCrossNoteId(migrated.notes[0].id);
        } else if (!isCancelled && (!loaded || loaded.length === 0)) {
          // Fallback to initial notes if empty
          setCrossNotes(INITIAL_CROSS_NOTES);
          setActiveCrossNoteId(INITIAL_CROSS_NOTES[0]?.id || null);
        }
      })
      .catch((err) => {
        console.error('Failed to load cross notes:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  // Linked cross-problem notes for current active problem
  const problemLinkedNotes = useMemo(() => {
    if (!activeProblem) return [];
    return crossNotes.filter(
      (n) => n.relatedProblemIds && n.relatedProblemIds.includes(activeProblem.id)
    );
  }, [activeProblem, crossNotes]);

  // Save or update an existing or new cross note
  const handleSaveCrossNote = (updatedNote: CrossProblemNote): Promise<boolean> => {
    const exists = crossNotesRef.current.some((n) => n.id === updatedNote.id);
    return exists
      ? handleSaveCrossNotesBatch([updatedNote])
      : handleSaveCrossNotesBatch([], [updatedNote]);
  };

  // Delete a cross note
  const handleDeleteCrossNote = (id: string) => {
    recordLocalDeletedCrossNoteId(id);
    setCrossNotes((prev) => {
      const next = prev.filter((n) => n.id !== id);
      persistAndNotify(next);
      if (activeCrossNoteId === id) {
        setActiveCrossNoteId(next[0]?.id || null);
      }
      return next;
    });
  };

  // Add an external AI Q&A exchange to a cross note's chat history
  const handleAddCrossNoteExchange = (
    noteId: string,
    question: string,
    response: string,
    aiModelName?: string,
    attachedFile?: FilePayload | null,
    questionType?: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | 'general'
  ) => {
    const userMsg: ChatMessage = {
      id: 'cross_ext_user_' + Date.now(),
      role: 'user',
      text: question.trim() || '（外部AIへの質問）',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachedFile: null,
      questionType: questionType || 'general',
    };

    const modelMsg: ChatMessage = {
      id: 'cross_ext_model_' + (Date.now() + 1),
      role: 'model',
      text: response.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      aiModelName: aiModelName || '外部AI',
      questionType: questionType || 'general',
    };

    setCrossNotes((prev) => {
      const next = prev.map((note) => {
        if (note.id === noteId) {
          return {
            ...note,
            chatHistory: [...(note.chatHistory || []), userMsg, modelMsg],
            updatedAt: new Date().toISOString(),
          };
        }
        return note;
      });
      persistAndNotify(next);
      return next;
    });
  };

  // Delete an individual chat message from a cross note
  const handleDeleteCrossNoteMessage = (noteId: string, messageId: string) => {
    recordLocalDeletedChatMessage(noteId, messageId);
    setCrossNotes((prev) => {
      const next = prev.map((note) => {
        if (note.id === noteId) {
          return {
            ...note,
            chatHistory: (note.chatHistory || []).filter((msg) => msg.id !== messageId),
            updatedAt: new Date().toISOString(),
          };
        }
        return note;
      });
      persistAndNotify(next);
      return next;
    });
  };

  // Edit an individual chat message text in a cross note
  const handleEditCrossNoteMessage = (noteId: string, messageId: string, newText: string) => {
    setCrossNotes((prev) => {
      const next = prev.map((note) => {
        if (note.id === noteId) {
          return {
            ...note,
            chatHistory: (note.chatHistory || []).map((msg) =>
              msg.id === messageId ? { ...msg, text: newText } : msg
            ),
            updatedAt: new Date().toISOString(),
          };
        }
        return note;
      });
      persistAndNotify(next);
      return next;
    });
  };

  // Clear all chat history for a cross note
  const handleClearCrossNoteHistory = (noteId: string) => {
    setCrossNotes((prev) => {
      const target = prev.find((n) => n.id === noteId);
      if (target?.chatHistory?.length) {
        recordLocalDeletedChatMessages(noteId, target.chatHistory.map((m) => m.id));
      }
      const next = prev.map((note) => {
        if (note.id === noteId) {
          return {
            ...note,
            chatHistory: [],
            updatedAt: new Date().toISOString(),
          };
        }
        return note;
      });
      persistAndNotify(next);
      return next;
    });
  };

  // Create a new blank or problem-linked cross note
  const handleCreateNewCrossNote = (prefilledProblemId?: string) => {
    let prefilledTags: string[] = ['全般'];
    if (prefilledProblemId) {
      const prob = problems.find((p) => p.id === prefilledProblemId);
      if (prob && prob.field) {
        prefilledTags = parseProblemFields(prob.field).slice(0, 3);
      }
    }
    const newNote: CrossProblemNote = {
      id: `cross_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: '',
      content: '',
      category: serializeProblemFields(prefilledTags),
      categories: prefilledTags,
      attachedFile: null,
      relatedProblemIds: prefilledProblemId ? [prefilledProblemId] : [],
      chatHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setCrossNotes((prev) => {
      const next = [newNote, ...prev];
      persistAndNotify(next);
      return next;
    });
    setActiveCrossNoteId(newNote.id);
    onNavigateToCrossNotes?.();
  };

  // ノート提案（new-note）の取り込み用: タイトルと本文を指定して新規ノートを作り、そのIDを返す（v197）
  const handleCreateCrossNoteFromProposal = (
    title: string,
    content: string,
    relatedProblemIds?: string[],
    bulletGroupLinks?: CrossProblemNote['bulletGroupLinks']
  ): { id: string; saved: Promise<boolean> } => {
    const now = new Date().toISOString();
    const newNote: CrossProblemNote = {
      id: `cross_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: title || '',
      content: content || '',
      category: serializeProblemFields(['全般']),
      categories: ['全般'],
      attachedFile: null,
      relatedProblemIds: Array.from(new Set(relatedProblemIds || [])),
      bulletGroupLinks: bulletGroupLinks || [],
      noteComments: [],
      chatHistory: [],
      createdAt: now,
      updatedAt: now,
    };
    return { id: newNote.id, saved: handleSaveCrossNotesBatch([], [newNote]) };
  };

  /**
   * 提案取り込み用: 既存ノートの更新と新規ノート作成をまとめて1回で保存する（v348〜）。
   * 作成したノートのIDを入力順で返す。保存できたかどうかも返す
   * （保存できるまで提案を取り込み済みにしないため）。
   */
  const handleApplyProposalNotes = async (
    updates: CrossProblemNote[],
    creations: {
      title: string;
      content: string;
      relatedProblemIds?: string[];
      bulletGroupLinks?: CrossProblemNote['bulletGroupLinks'];
      recentProposalChanges?: CrossProblemNote['recentProposalChanges'];
    }[]
  ): Promise<{ createdIds: string[]; saved: boolean }> => {
    const now = new Date().toISOString();
    const newNotes: CrossProblemNote[] = creations.map((c, i) => ({
      id: `cross_note_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
      title: c.title || '',
      content: c.content || '',
      category: serializeProblemFields(['全般']),
      categories: ['全般'],
      attachedFile: null,
      relatedProblemIds: Array.from(new Set(c.relatedProblemIds || [])),
      bulletGroupLinks: c.bulletGroupLinks || [],
      recentProposalChanges: c.recentProposalChanges || [],
      noteComments: [],
      chatHistory: [],
      createdAt: now,
      updatedAt: now,
    }));
    const saved = await handleSaveCrossNotesBatch(updates, newNotes);
    return { createdIds: newNotes.map((n) => n.id), saved };
  };

  // Add a selected quote to a new cross note
  const handleAddQuoteToCrossNote = (quotedText: string, targetProblemId?: string | null) => {
    const targetProblem =
      (targetProblemId ? problems.find((p) => p.id === targetProblemId) : null) || activeProblem;

    const problemTitle = targetProblem
      ? `${targetProblem.university ? `【${targetProblem.university}】` : ''}${targetProblem.title}`
      : '';

    // Extract sensible concise title from the quote: look for readable text first
    const textLines = quotedText
      .split('\n')
      .map((l) => l.replace(/^[#>\s・\-\*]+/, '').trim())
      .filter((l) => l.length > 0 && !l.startsWith('$$') && !l.startsWith('\\'));
    const candidateTitle = textLines.length > 0 ? textLines[0] : '';

    const noteTitle =
      candidateTitle.length > 0 && candidateTitle.length < 32
        ? `【要点】${candidateTitle}`
        : problemTitle
        ? `${problemTitle}からの解法ルール`
        : '数式着眼点メモ';

    const formattedQuote = quotedText.startsWith('>')
      ? quotedText
      : formatAsMarkdownQuote(quotedText);

    const initialContent = `### 引用・着眼点\n${formattedQuote}\n\n### 普遍的な教訓・マイルール\n・`;

    const targetTags = targetProblem?.field ? parseProblemFields(targetProblem.field).slice(0, 3) : ['全般'];

    const newNote: CrossProblemNote = {
      id: `cross_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: noteTitle,
      content: initialContent,
      category: serializeProblemFields(targetTags),
      categories: targetTags,
      attachedFile: null,
      relatedProblemIds: targetProblem ? [targetProblem.id] : [],
      chatHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setCrossNotes((prev) => {
      const next = [newNote, ...prev];
      persistAndNotify(next);
      return next;
    });
    setActiveCrossNoteId(newNote.id);
    onNavigateToCrossNotes?.();
  };

  // Import merge cross notes
  const handleImportMergeCrossNotes = (importedCrossNotes: CrossProblemNote[]) => {
    if (!importedCrossNotes || importedCrossNotes.length === 0) return;
    const existingNoteIds = new Set(crossNotes.map((n) => n.id));
    const newNotes: CrossProblemNote[] = [];
    importedCrossNotes.forEach((note, idx) => {
      const safeId =
        note.id && !existingNoteIds.has(note.id)
          ? note.id
          : `cross_note_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`;
      newNotes.push({ ...note, id: safeId });
      existingNoteIds.add(safeId);
    });
    const mergedNotes = [...newNotes, ...crossNotes];
    setCrossNotes(mergedNotes);
    persistAndNotify(mergedNotes);
  };

  // Import overwrite cross notes
  const handleImportOverwriteCrossNotes = (importedCrossNotes: CrossProblemNote[]) => {
    if (!importedCrossNotes) return;
    setCrossNotes(importedCrossNotes);
    setActiveCrossNoteId(importedCrossNotes[0]?.id || null);
    persistAndNotify(importedCrossNotes);
  };

  // Create and save an If-Then cross note extracted from problem explanation (Section 6)
  const handleSaveIfThenFromProblem = (problem: MathProblem) => {
    const newNote = createIfThenNoteFromProblem(problem);
    setCrossNotes((prev) => {
      // If note with same ID exists, update it; otherwise add to top
      const exists = prev.some((n) => n.id === newNote.id);
      const next = exists ? prev.map((n) => (n.id === newNote.id ? newNote : n)) : [newNote, ...prev];
      persistAndNotify(next);
      return next;
    });
    setActiveCrossNoteId(newNote.id);
    onNavigateToCrossNotes?.();
    return newNote;
  };

  // Reset cross notes to initial state
  const handleResetCrossNotes = () => {
    setCrossNotes(INITIAL_CROSS_NOTES);
    setActiveCrossNoteId(INITIAL_CROSS_NOTES[0]?.id || null);
    persistAndNotify(INITIAL_CROSS_NOTES);
  };

  // Stage B: Single-card CRUD handlers using B-2 atomic helpers
  const handleAddCardToCrossNote = useCallback(
    async (noteId: string, cardInput: CreateHeuristicCardInput) => {
      const result = await addCardToCrossNote(noteId, cardInput);
      setCrossNotes((prev) =>
        prev.map((n) => (n.id === noteId ? result.updatedNote : n))
      );
      onCrossNotesSaved?.(
        crossNotes.map((n) => (n.id === noteId ? result.updatedNote : n))
      );
      return result;
    },
    [crossNotes, onCrossNotesSaved]
  );

  const handleUpdateCardInCrossNote = useCallback(
    async (noteId: string, cardId: string, updates: UpdateHeuristicRuleCardInput) => {
      const result = await updateCardInCrossNote(noteId, cardId, updates);
      setCrossNotes((prev) =>
        prev.map((n) => (n.id === noteId ? result.updatedNote : n))
      );
      onCrossNotesSaved?.(
        crossNotes.map((n) => (n.id === noteId ? result.updatedNote : n))
      );
      return result;
    },
    [crossNotes, onCrossNotesSaved]
  );

  const handleDeleteCardFromCrossNote = useCallback(
    async (noteId: string, cardId: string) => {
      const result = await deleteCardFromCrossNote(noteId, cardId);
      // 墓標を記録して、古い状態の他端末から復活しないようにする（v227）
      recordLocalDeletedHeuristicCardId(cardId);
      setCrossNotes((prev) =>
        prev.map((n) => (n.id === noteId ? result.updatedNote : n))
      );
      onCrossNotesSaved?.(
        crossNotes.map((n) => (n.id === noteId ? result.updatedNote : n))
      );
      return result;
    },
    [crossNotes, onCrossNotesSaved]
  );

  return {
    crossNotes,
    setCrossNotes,
    saveCloudMergedCrossNotes,
    activeCrossNoteId,
    setActiveCrossNoteId,
    problemLinkedNotes,
    handleSaveCrossNote,
    handleSaveCrossNotesBatch,
    handleApplyProposalNotes,
    handleDeleteCrossNote,
    handleAddCrossNoteExchange,
    handleDeleteCrossNoteMessage,
    handleEditCrossNoteMessage,
    handleClearCrossNoteHistory,
    handleCreateNewCrossNote,
    handleCreateCrossNoteFromProposal,
    handleSaveIfThenFromProblem,
    handleAddQuoteToCrossNote,
    handleImportMergeCrossNotes,
    handleImportOverwriteCrossNotes,
    handleResetCrossNotes,
    // Stage B: Single card CRUD exports
    handleAddCardToCrossNote,
    handleUpdateCardInCrossNote,
    handleDeleteCardFromCrossNote,
  };
}
