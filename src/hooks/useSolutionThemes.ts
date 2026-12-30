/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { SolutionTheme, MathProblem, ChatMessage, FilePayload } from '../types';
import { loadSolutionThemes, saveSolutionThemes, clearAllSolutionThemes } from '../lib/solutionDictStorage';
import { formatAsMarkdownQuote } from '../lib/selectionQuoteUtils';
import { parseProblemFields, serializeProblemFields } from '../lib/tagUtils';
import { createSolutionThemeFromProblem } from '../lib/principleExtractor';
import { recordLocalDeletedSolutionThemeId, recordLocalDeletedChatMessage, recordLocalDeletedChatMessages } from '../lib/deletedIds';

interface UseSolutionThemesOptions {
  problems?: MathProblem[];
  activeProblem?: MathProblem | null;
  onNavigateToSolutionDict?: () => void;
  onThemesSaved?: (themes: SolutionTheme[]) => void;
}

export function useSolutionThemes(options?: UseSolutionThemesOptions) {
  const { problems = [], activeProblem = null, onNavigateToSolutionDict, onThemesSaved } = options || {};

  const [themes, setThemes] = useState<SolutionTheme[]>([]);
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Helper to persist to storage and trigger callbacks
  const persistAndNotify = useCallback((nextThemes: SolutionTheme[]) => {
    setThemes(nextThemes);
    saveSolutionThemes(nextThemes).catch(console.error);
    onThemesSaved?.(nextThemes);
  }, [onThemesSaved]);

  // Safe setter for cloud merged themes
  const saveCloudMergedThemes = useCallback((merged: SolutionTheme[]) => {
    setThemes(merged);
    saveSolutionThemes(merged).catch(console.error);
  }, []);

  // Initial load on mount
  useEffect(() => {
    let isCancelled = false;
    loadSolutionThemes()
      .then((loaded) => {
        if (!isCancelled) {
          const list = loaded || [];
          setThemes(list);
          if (list.length > 0 && !activeThemeId) {
            setActiveThemeId(list[0].id);
          }
          setIsLoading(false);
        }
      })
      .catch((err) => {
        console.error('Failed to load solution themes in hook:', err);
        if (!isCancelled) {
          setThemes([]);
          setIsLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  // Linked solution themes for current active problem
  const problemLinkedThemes = useMemo(() => {
    if (!activeProblem) return [];
    return themes.filter(
      (t) => t.relatedProblemIds && t.relatedProblemIds.includes(activeProblem.id)
    );
  }, [activeProblem, themes]);

  // Save or update an existing or new solution theme
  const handleSaveTheme = useCallback((updatedTheme: SolutionTheme) => {
    setThemes((prev) => {
      const exists = prev.some((t) => t.id === updatedTheme.id);
      const next = exists
        ? prev.map((t) => (t.id === updatedTheme.id ? { ...updatedTheme, updatedAt: new Date().toISOString() } : t))
        : [{ ...updatedTheme, updatedAt: new Date().toISOString() }, ...prev];
      persistAndNotify(next);
      return next;
    });
  }, [persistAndNotify]);

  // Backward compatible addTheme
  const addTheme = useCallback((newThemeData: Omit<SolutionTheme, 'id' | 'createdAt' | 'updatedAt'>) => {
    const title = (newThemeData.title || newThemeData.themeTitle || '無題の解法').trim();
    const newTheme: SolutionTheme = {
      ...newThemeData,
      id: `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title,
      themeTitle: newThemeData.themeTitle || title,
      content: newThemeData.content || '',
      relatedProblemIds: newThemeData.relatedProblemIds || [],
      categories: newThemeData.categories || (newThemeData.category ? [newThemeData.category] : ['全般']),
      chatHistory: newThemeData.chatHistory || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    handleSaveTheme(newTheme);
    setActiveThemeId(newTheme.id);
    return newTheme;
  }, [handleSaveTheme]);

  // Backward compatible updateTheme
  const updateTheme = useCallback((updatedTheme: SolutionTheme) => {
    handleSaveTheme(updatedTheme);
  }, [handleSaveTheme]);

  // Delete a theme（削除を墓標に記録し、同期で他端末へ伝播させて復活を防ぐ）
  const handleDeleteTheme = useCallback((id: string) => {
    recordLocalDeletedSolutionThemeId(id);
    setThemes((prev) => {
      const next = prev.filter((t) => t.id !== id);
      persistAndNotify(next);
      if (activeThemeId === id) {
        setActiveThemeId(next[0]?.id || null);
      }
      return next;
    });
  }, [activeThemeId, persistAndNotify]);

  // Create a new blank or problem-linked solution theme
  const handleCreateNewTheme = useCallback((prefilledProblemId?: string) => {
    let prefilledTags: string[] = ['全般'];
    if (prefilledProblemId) {
      const prob = problems.find((p) => p.id === prefilledProblemId);
      if (prob && prob.field) {
        prefilledTags = parseProblemFields(prob.field).slice(0, 3);
      }
    }

    const title = '';
    const newTheme: SolutionTheme = {
      id: `st_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title,
      themeTitle: title,
      content: '',
      category: serializeProblemFields(prefilledTags),
      categories: prefilledTags,
      attachedFile: null,
      relatedProblemIds: prefilledProblemId ? [prefilledProblemId] : [],
      chatHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setThemes((prev) => {
      const next = [newTheme, ...prev];
      persistAndNotify(next);
      return next;
    });
    setActiveThemeId(newTheme.id);
    onNavigateToSolutionDict?.();
  }, [problems, persistAndNotify, onNavigateToSolutionDict]);

  // Add a selected quote to a new solution theme
  const handleAddQuoteToTheme = useCallback((quotedText: string, targetProblemId?: string | null) => {
    const targetProblem =
      (targetProblemId ? problems.find((p) => p.id === targetProblemId) : null) || activeProblem;

    const problemTitle = targetProblem
      ? `${targetProblem.university ? `【${targetProblem.university}】` : ''}${targetProblem.title}`
      : '';

    const textLines = quotedText
      .split('\n')
      .map((l) => l.replace(/^[#>\s・\-\*]+/, '').trim())
      .filter((l) => l.length > 0 && !l.startsWith('$$') && !l.startsWith('\\'));
    const candidateTitle = textLines.length > 0 ? textLines[0] : '';

    const themeTitle =
      candidateTitle.length > 0 && candidateTitle.length < 32
        ? `【定石】${candidateTitle}`
        : problemTitle
        ? `${problemTitle}の解法パターン`
        : '典型解法メモ';

    const formattedQuote = quotedText.startsWith('>')
      ? quotedText
      : formatAsMarkdownQuote(quotedText);

    const initialContent = `### 典型的な問題文・式の形\n${formattedQuote}\n\n### 解法定石・ステップ手順\n1. `;

    const targetTags = targetProblem?.field ? parseProblemFields(targetProblem.field).slice(0, 3) : ['全般'];

    const newTheme: SolutionTheme = {
      id: `st_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: themeTitle,
      themeTitle,
      content: initialContent,
      category: serializeProblemFields(targetTags),
      categories: targetTags,
      attachedFile: null,
      relatedProblemIds: targetProblem ? [targetProblem.id] : [],
      chatHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setThemes((prev) => {
      const next = [newTheme, ...prev];
      persistAndNotify(next);
      return next;
    });
    setActiveThemeId(newTheme.id);
    onNavigateToSolutionDict?.();
  }, [problems, activeProblem, persistAndNotify, onNavigateToSolutionDict]);

  // Add external AI exchange to chat history
  const handleAddThemeExchange = useCallback((
    themeId: string,
    question: string,
    response: string,
    aiModelName?: string,
    attachedFile?: FilePayload | null,
    questionType?: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | 'general'
  ) => {
    const userMsg: ChatMessage = {
      id: 'st_ext_user_' + Date.now(),
      role: 'user',
      text: question.trim() || '（外部AIへの質問）',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachedFile: null,
      questionType: questionType || 'general',
    };

    const modelMsg: ChatMessage = {
      id: 'st_ext_model_' + (Date.now() + 1),
      role: 'model',
      text: response.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      aiModelName: aiModelName || '外部AI',
      questionType: questionType || 'general',
    };

    setThemes((prev) => {
      const next = prev.map((t) => {
        if (t.id === themeId) {
          return {
            ...t,
            chatHistory: [...(t.chatHistory || []), userMsg, modelMsg],
            updatedAt: new Date().toISOString(),
          };
        }
        return t;
      });
      persistAndNotify(next);
      return next;
    });
  }, [persistAndNotify]);

  // Delete chat message
  const handleDeleteThemeMessage = useCallback((themeId: string, messageId: string) => {
    recordLocalDeletedChatMessage(themeId, messageId);
    setThemes((prev) => {
      const next = prev.map((t) => {
        if (t.id === themeId) {
          return {
            ...t,
            chatHistory: (t.chatHistory || []).filter((m) => m.id !== messageId),
            updatedAt: new Date().toISOString(),
          };
        }
        return t;
      });
      persistAndNotify(next);
      return next;
    });
  }, [persistAndNotify]);

  // Edit chat message
  const handleEditThemeMessage = useCallback((themeId: string, messageId: string, newText: string) => {
    setThemes((prev) => {
      const next = prev.map((t) => {
        if (t.id === themeId) {
          return {
            ...t,
            chatHistory: (t.chatHistory || []).map((m) =>
              m.id === messageId ? { ...m, text: newText } : m
            ),
            updatedAt: new Date().toISOString(),
          };
        }
        return t;
      });
      persistAndNotify(next);
      return next;
    });
  }, [persistAndNotify]);

  // Clear chat history
  const handleClearThemeHistory = useCallback((themeId: string) => {
    setThemes((prev) => {
      const target = prev.find((t) => t.id === themeId);
      if (target?.chatHistory?.length) {
        recordLocalDeletedChatMessages(themeId, target.chatHistory.map((m) => m.id));
      }
      const next = prev.map((t) => {
        if (t.id === themeId) {
          return {
            ...t,
            chatHistory: [],
            updatedAt: new Date().toISOString(),
          };
        }
        return t;
      });
      persistAndNotify(next);
      return next;
    });
  }, [persistAndNotify]);

  // Import Merge
  const handleImportMergeThemes = useCallback((importedThemes: SolutionTheme[]) => {
    if (!importedThemes || importedThemes.length === 0) return;

    const existingIds = new Set(themes.map((t) => t.id));
    const newThemesToAdd: SolutionTheme[] = [];

    importedThemes.forEach((item, idx) => {
      const safeId =
        item.id && !existingIds.has(item.id)
          ? item.id
          : `st_imp_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`;
      newThemesToAdd.push({
        ...item,
        id: safeId,
        title: item.title || item.themeTitle || '無題の解法',
      });
      existingIds.add(safeId);
    });

    const merged = [...newThemesToAdd, ...themes];
    persistAndNotify(merged);
  }, [themes, persistAndNotify]);

  // Import Overwrite
  const handleImportOverwriteThemes = useCallback((importedThemes: SolutionTheme[]) => {
    if (!importedThemes) return;
    persistAndNotify(importedThemes);
    setActiveThemeId(importedThemes[0]?.id || null);
  }, [persistAndNotify]);

  // Save / extract If-Then into Solution Theme from problem
  const handleSaveIfThenFromProblem = useCallback((problem: MathProblem) => {
    const newTheme = createSolutionThemeFromProblem(problem);
    setThemes((prev) => {
      const exists = prev.some((t) => t.id === newTheme.id);
      const next = exists ? prev.map((t) => (t.id === newTheme.id ? newTheme : t)) : [newTheme, ...prev];
      persistAndNotify(next);
      return next;
    });
    setActiveThemeId(newTheme.id);
    onNavigateToSolutionDict?.();
    return newTheme;
  }, [persistAndNotify, onNavigateToSolutionDict]);

  // Reset / Clear all themes
  const handleResetThemes = useCallback(() => {
    clearAllSolutionThemes().catch(console.error);
    setThemes([]);
    setActiveThemeId(null);
    onThemesSaved?.([]);
  }, [onThemesSaved]);

  return {
    themes,
    setThemes,
    saveCloudMergedThemes,
    activeThemeId,
    setActiveThemeId,
    problemLinkedThemes,
    handleSaveTheme,
    handleDeleteTheme,
    handleCreateNewTheme,
    handleSaveIfThenFromProblem,
    handleAddQuoteToTheme,
    handleAddThemeExchange,
    handleDeleteThemeMessage,
    handleEditThemeMessage,
    handleClearThemeHistory,
    handleImportMergeThemes,
    handleImportOverwriteThemes,
    handleResetThemes,
    isLoading,

    // Aliases for backward compatibility
    addTheme,
    updateTheme,
    deleteTheme: handleDeleteTheme,
    resetThemes: handleResetThemes,
    importMergeThemes: handleImportMergeThemes,
    importOverwriteThemes: handleImportOverwriteThemes,
  };
}
