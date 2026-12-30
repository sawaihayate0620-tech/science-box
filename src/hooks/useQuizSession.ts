/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useMemo, useCallback } from 'react';
import { MathProblem } from '../types';
import { QuizFilterOptions, DEFAULT_QUIZ_FILTER_OPTIONS, filterQuizCandidates } from '../lib/quizUtils';

interface UseQuizSessionOptions {
  problems: MathProblem[];
  onError?: (message: string) => void;
}

export function useQuizSession({ problems, onError }: UseQuizSessionOptions) {
  const [quizProblemId, setQuizProblemId] = useState<string | null>(null);
  const [isQuizConfigModalOpen, setIsQuizConfigModalOpen] = useState(false);
  const [quizFilterOptions, setQuizFilterOptions] = useState<QuizFilterOptions>(DEFAULT_QUIZ_FILTER_OPTIONS);
  const [currentQuizFilterForModal, setCurrentQuizFilterForModal] = useState<QuizFilterOptions | null>(null);

  // Active quiz problem object
  const quizProblem = useMemo(() => {
    return problems.find((p) => p.id === quizProblemId) || null;
  }, [problems, quizProblemId]);

  // Dynamically memoized list of problems that match current quiz filter options
  const currentQuizCandidates = useMemo(() => {
    return filterQuizCandidates(problems, quizFilterOptions);
  }, [problems, quizFilterOptions]);

  // Start 10-second quiz directly with specific problem
  const handleStartQuiz = useCallback((prob: MathProblem) => {
    setQuizProblemId(prob.id);
  }, []);

  // Open Random Quiz Config Modal (with optional preset filter)
  const handleOpenQuizConfig = (initialFilter?: QuizFilterOptions) => {
    if (initialFilter) {
      setCurrentQuizFilterForModal(initialFilter);
    } else {
      setCurrentQuizFilterForModal(quizFilterOptions);
    }
    setIsQuizConfigModalOpen(true);
  };

  // Start Random Quiz with specific filter condition (Genre, Keyword, Weak)
  const handleStartRandomQuizWithFilter = (filter: QuizFilterOptions) => {
    const candidates = filterQuizCandidates(problems, filter);
    if (candidates.length === 0) {
      onError?.('条件に一致する問題がありません。分野やキーワード条件を広げてお試しください。');
      return;
    }

    let selectable = candidates;
    if (candidates.length > 1 && quizProblemId) {
      selectable = candidates.filter((p) => p.id !== quizProblemId);
    }

    const randomIndex = Math.floor(Math.random() * selectable.length);
    const chosen = selectable[randomIndex];

    setQuizFilterOptions(filter);
    setQuizProblemId(chosen.id);
    setIsQuizConfigModalOpen(false);
  };

  // Next problem in quiz while maintaining the active filter options
  const handleNextRandomQuiz = () => {
    const candidates = filterQuizCandidates(problems, quizFilterOptions);
    if (candidates.length === 0) {
      // Fallback to all problems with analysis/breakthrough if current filter yields nothing
      const allCandidates = problems.filter(
        (p) => !!p.analysisResult || !!p.breakthroughPoint || !!p.problemText
      );
      if (allCandidates.length === 0) {
        onError?.('出題可能な問題がありません。');
        return;
      }
      const randomIndex = Math.floor(Math.random() * allCandidates.length);
      setQuizProblemId(allCandidates[randomIndex].id);
      return;
    }

    let selectable = candidates;
    if (candidates.length > 1 && quizProblemId) {
      selectable = candidates.filter((p) => p.id !== quizProblemId);
    }

    const randomIndex = Math.floor(Math.random() * selectable.length);
    const chosen = selectable[randomIndex];
    setQuizProblemId(chosen.id);
  };

  // Quick random quiz starter
  const handleRandomQuiz = (preferWeak = false) => {
    const filter: QuizFilterOptions = {
      tag: 'すべて',
      keyword: '',
      onlyWeak: preferWeak,
    };
    handleStartRandomQuizWithFilter(filter);
  };

  return {
    quizProblemId,
    setQuizProblemId,
    quizProblem,
    isQuizConfigModalOpen,
    setIsQuizConfigModalOpen,
    quizFilterOptions,
    setQuizFilterOptions,
    currentQuizFilterForModal,
    setCurrentQuizFilterForModal,
    currentQuizCandidates,
    handleStartQuiz,
    handleOpenQuizConfig,
    handleStartRandomQuizWithFilter,
    handleNextRandomQuiz,
    handleRandomQuiz,
  };
}
