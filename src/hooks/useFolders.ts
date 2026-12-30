/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { ProblemFolder, MathProblem } from '../types';
import { loadFolders, saveFolders, INITIAL_FOLDERS } from '../lib/folderStorage';
import { getProblemFolderIds } from '../lib/folderUtils';
import { recordLocalDeletedFolderId } from '../lib/deletedIds';

interface UseFoldersOptions {
  problems: MathProblem[];
  saveProblems: (problems: MathProblem[]) => void;
  onFoldersSaved?: (folders: ProblemFolder[]) => void;
}

export function useFolders({ problems, saveProblems, onFoldersSaved }: UseFoldersOptions) {
  const [folders, setFolders] = useState<ProblemFolder[]>([]);

  // Initial load from IndexedDB on mount
  useEffect(() => {
    let isCancelled = false;

    loadFolders()
      .then((loaded) => {
        if (!isCancelled && loaded && loaded.length > 0) {
          setFolders(loaded);
        } else if (!isCancelled && (!loaded || loaded.length === 0)) {
          // If no folders found, keep INITIAL_FOLDERS fallback
          setFolders(INITIAL_FOLDERS);
        }
      })
      .catch((fErr) => {
        console.error('Failed to load folders:', fErr);
        if (!isCancelled) {
          setFolders(INITIAL_FOLDERS);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  // Create a new folder
  const handleCreateFolder = async (name: string, color: string, description?: string) => {
    const nextOrder = folders.length;
    const newFolder: ProblemFolder = {
      id: 'folder_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      name,
      color,
      description,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      order: nextOrder,
    };
    const updated = [...folders, newFolder].map((f, idx) => ({ ...f, order: idx }));
    setFolders(updated);
    await saveFolders(updated);
    onFoldersSaved?.(updated);
    return newFolder;
  };

  // Update folder details
  const handleUpdateFolder = async (folderId: string, name: string, color: string, description?: string) => {
    const updated = folders.map((f) =>
      f.id === folderId
        ? {
            ...f,
            name,
            color,
            description,
            updatedAt: new Date().toISOString(),
          }
        : f
    );
    setFolders(updated);
    await saveFolders(updated);
    onFoldersSaved?.(updated);
  };

  // Reorder folders
  const handleReorderFolders = async (reorderedFolders: ProblemFolder[]) => {
    const prevFolderMap = new Map(folders.map((f) => [f.id, f]));
    let anyChanged = false;
    const now = new Date().toISOString();

    const normalized = reorderedFolders.map((f, idx) => {
      const prev = prevFolderMap.get(f.id);
      const isOrderChanged = !prev || prev.order !== idx;
      if (isOrderChanged) {
        anyChanged = true;
        return { ...f, order: idx, updatedAt: now };
      }
      return { ...f, order: idx };
    });

    if (!anyChanged) return;

    setFolders(normalized);
    await saveFolders(normalized);
    onFoldersSaved?.(normalized);
  };

  // Delete folder and unassign from affected problems
  const handleDeleteFolder = async (folderId: string) => {
    // 墓標を残す。無いと Gist 同期の合体で削除したフォルダが復活する（ゾンビ化）。
    recordLocalDeletedFolderId(folderId);
    const updatedFolders = folders.filter((f) => f.id !== folderId).map((f, idx) => ({ ...f, order: idx }));
    setFolders(updatedFolders);
    await saveFolders(updatedFolders);
    onFoldersSaved?.(updatedFolders);

    // Unassign deleted folder from any problems
    const updatedProblems = problems.map((p) => {
      const currentIds = getProblemFolderIds(p);
      if (currentIds.includes(folderId)) {
        const remaining = currentIds.filter((id) => id !== folderId);
        return {
          ...p,
          folderIds: remaining,
          folderId: remaining[0] || null,
        };
      }
      return p;
    });

    if (updatedProblems.some((p, i) => p !== problems[i])) {
      saveProblems(updatedProblems);
    }
  };

  // Move problems to a specific single folder (or unassign if null)
  const handleMoveProblemsToFolder = (problemIds: string[], targetFolderId: string | null) => {
    const idSet = new Set(problemIds);
    const updated = problems.map((p) => {
      if (!idSet.has(p.id)) return p;
      if (targetFolderId === null) {
        return {
          ...p,
          folderId: null,
          folderIds: [],
        };
      }
      return {
        ...p,
        folderId: targetFolderId,
        folderIds: [targetFolderId],
      };
    });
    saveProblems(updated);
  };

  // Update problems' multiple folder assignments
  const handleUpdateProblemsFolders = (problemIds: string[], targetFolderIds: string[]) => {
    const idSet = new Set(problemIds);
    const normalized = targetFolderIds.filter(Boolean);
    const updated = problems.map((p) => {
      if (!idSet.has(p.id)) return p;
      return {
        ...p,
        folderId: normalized[0] || null,
        folderIds: normalized,
      };
    });
    saveProblems(updated);
  };

  // Add folders to multiple problems without overwriting their existing folders
  const handleAddProblemsToFolders = (problemIds: string[], folderIdsToAdd: string[]) => {
    const idSet = new Set(problemIds);
    const toAdd = folderIdsToAdd.filter(Boolean);
    if (toAdd.length === 0 || idSet.size === 0) return;

    const updated = problems.map((p) => {
      if (!idSet.has(p.id)) return p;
      const current = getProblemFolderIds(p);
      const merged = Array.from(new Set([...current, ...toAdd]));
      return {
        ...p,
        folderId: merged[0] || null,
        folderIds: merged,
      };
    });
    saveProblems(updated);
  };

  // Import merge folders
  const handleImportMergeFolders = (importedFolders: ProblemFolder[]) => {
    if (!importedFolders || importedFolders.length === 0) return;
    const existingFolderIds = new Set(folders.map((f) => f.id));
    const newFolders = importedFolders.filter((f) => !existingFolderIds.has(f.id));
    if (newFolders.length > 0) {
      const merged = [...folders, ...newFolders].map((f, idx) => ({ ...f, order: idx }));
      setFolders(merged);
      saveFolders(merged).catch(console.error);
    }
  };

  // Import overwrite folders
  const handleImportOverwriteFolders = (importedFolders: ProblemFolder[]) => {
    if (!importedFolders) return;
    const normalized = importedFolders.map((f, idx) => ({
      ...f,
      order: typeof f.order === 'number' ? f.order : idx,
    }));
    setFolders(normalized);
    saveFolders(normalized).catch(console.error);
  };

  // Reset folders to initial state
  const handleResetFolders = () => {
    setFolders(INITIAL_FOLDERS);
    saveFolders(INITIAL_FOLDERS).catch(console.error);
  };

  return {
    folders,
    setFolders,
    handleCreateFolder,
    handleUpdateFolder,
    handleDeleteFolder,
    handleReorderFolders,
    handleMoveProblemsToFolder,
    handleUpdateProblemsFolders,
    handleAddProblemsToFolders,
    handleImportMergeFolders,
    handleImportOverwriteFolders,
    handleResetFolders,
  };
}
