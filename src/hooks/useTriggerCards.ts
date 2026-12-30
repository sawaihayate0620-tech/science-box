/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';
import { TriggerCard } from '../types';
import { loadTriggerCards, saveTriggerCards, INITIAL_TRIGGER_CARDS } from '../lib/triggerCardStorage';
import { recordLocalDeletedTriggerCardId } from '../lib/deletedIds';

export interface UseTriggerCardsOptions {
  onCardsSaved?: (cards: TriggerCard[]) => void;
}

export function useTriggerCards(options?: UseTriggerCardsOptions) {
  const [cards, setCards] = useState<TriggerCard[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Load cards on mount
  useEffect(() => {
    let isCancelled = false;
    loadTriggerCards()
      .then((loaded) => {
        if (!isCancelled) {
          // null は本当に初回だけ初期サンプル。空配列は全削除済みの
          // 正しい状態としてそのまま使う（v290）。
          if (loaded === null) {
            setCards(INITIAL_TRIGGER_CARDS);
            saveTriggerCards(INITIAL_TRIGGER_CARDS);
          } else {
            setCards(loaded);
          }
          setIsLoading(false);
        }
      })
      .catch((err) => {
        console.error('Failed to load trigger cards in hook:', err);
        if (!isCancelled) {
          setCards([]);
          setIsLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  // Save changes
  const persistCards = useCallback((newCards: TriggerCard[]) => {
    setCards(newCards);
    saveTriggerCards(newCards);
    options?.onCardsSaved?.(newCards);
  }, [options]);

  // Add new card
  const handleAddCard = useCallback((newCardData: Omit<TriggerCard, 'id' | 'createdAt' | 'updatedAt'>) => {
    const newCard: TriggerCard = {
      ...newCardData,
      id: `tc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const updated = [newCard, ...cards];
    persistCards(updated);
    return newCard;
  }, [cards, persistCards]);

  // Update existing card
  const handleUpdateCard = useCallback((updatedCard: TriggerCard) => {
    const updated = cards.map((c) =>
      c.id === updatedCard.id
        ? { ...updatedCard, updatedAt: new Date().toISOString() }
        : c
    );
    persistCards(updated);
  }, [cards, persistCards]);

  // Delete card（削除を墓標に記録し、同期で他端末へ伝播させて復活を防ぐ）
  const handleDeleteCard = useCallback((cardId: string) => {
    recordLocalDeletedTriggerCardId(cardId);
    const updated = cards.filter((c) => c.id !== cardId);
    persistCards(updated);
  }, [cards, persistCards]);

  // Toggle mastered status
  const handleToggleMastered = useCallback((cardId: string, forcedValue?: boolean) => {
    const updated = cards.map((c) => {
      if (c.id === cardId) {
        return {
          ...c,
          mastered: forcedValue !== undefined ? forcedValue : !c.mastered,
          updatedAt: new Date().toISOString()
        };
      }
      return c;
    });
    persistCards(updated);
  }, [cards, persistCards]);

  // Import Merge
  const handleImportMergeCards = useCallback((importedCards: TriggerCard[]) => {
    if (!importedCards || importedCards.length === 0) return;

    const existingIds = new Set(cards.map((c) => c.id));
    const newCardsToAdd: TriggerCard[] = [];

    importedCards.forEach((item) => {
      let safeId = item.id;
      if (existingIds.has(safeId)) {
        safeId = `tc_imp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      }
      existingIds.add(safeId);
      newCardsToAdd.push({
        ...item,
        id: safeId,
      });
    });

    const merged = [...cards, ...newCardsToAdd];
    persistCards(merged);
  }, [cards, persistCards]);

  // Import Overwrite
  const handleImportOverwriteCards = useCallback((importedCards: TriggerCard[]) => {
    // 空の上書きは空として適用する（初期サンプルへ戻さない。v290）
    persistCards(Array.isArray(importedCards) ? importedCards : []);
  }, [persistCards]);

  // Reset to initial 10 cards
  const handleResetToInitial = useCallback(() => {
    persistCards(INITIAL_TRIGGER_CARDS);
  }, [persistCards]);

  return {
    cards,
    isLoading,
    addCard: handleAddCard,
    updateCard: handleUpdateCard,
    deleteCard: handleDeleteCard,
    toggleMastered: handleToggleMastered,
    resetToInitial: handleResetToInitial,
    resetCards: handleResetToInitial,
    importMergeCards: handleImportMergeCards,
    importOverwriteCards: handleImportOverwriteCards,
    setAllCards: persistCards
  };
}
