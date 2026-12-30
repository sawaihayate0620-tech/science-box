/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem } from '../types';

/**
 * Returns all folder IDs that a problem belongs to as a normalized array of non-empty strings.
 * Supports both new `folderIds` (string[]) and legacy `folderId` (string | null).
 */
export function getProblemFolderIds(problem: Partial<MathProblem> | null | undefined): string[] {
  if (!problem) return [];
  const ids = new Set<string>();

  if (Array.isArray(problem.folderIds)) {
    for (const id of problem.folderIds) {
      if (typeof id === 'string' && id.trim()) {
        ids.add(id.trim());
      }
    }
  }

  if (typeof problem.folderId === 'string' && problem.folderId.trim()) {
    ids.add(problem.folderId.trim());
  }

  return Array.from(ids);
}

/**
 * Checks if a problem belongs to a specific folder ID or filter.
 * filterFolderId can be:
 * - 'すべて' or 'all': returns true
 * - 'uncategorized': returns true if problem belongs to 0 folders or none of existing folders
 * - specific folder ID: returns true if problem's folderIds includes it
 */
export function problemMatchesFolder(
  problem: Partial<MathProblem> | null | undefined,
  filterFolderId: string,
  existingFolderIds?: Set<string> | string[]
): boolean {
  if (!filterFolderId || filterFolderId === 'すべて' || filterFolderId === 'all') {
    return true;
  }

  const assigned = getProblemFolderIds(problem);

  if (filterFolderId === 'uncategorized') {
    if (assigned.length === 0) return true;
    if (existingFolderIds) {
      const validSet = existingFolderIds instanceof Set ? existingFolderIds : new Set(existingFolderIds);
      // If none of assigned folder IDs are in the existing valid folders, consider uncategorized
      return !assigned.some((id) => validSet.has(id));
    }
    return false;
  }

  return assigned.includes(filterFolderId);
}

/**
 * Normalizes a problem's folderIds and folderId properties.
 */
export function normalizeProblemFolderIds(
  folderIds?: string[] | null,
  legacyFolderId?: string | null
): { folderIds: string[]; folderId: string | null } {
  const ids = new Set<string>();
  if (Array.isArray(folderIds)) {
    for (const id of folderIds) {
      if (typeof id === 'string' && id.trim()) ids.add(id.trim());
    }
  }
  if (typeof legacyFolderId === 'string' && legacyFolderId.trim()) {
    ids.add(legacyFolderId.trim());
  }

  const resultList = Array.from(ids);
  return {
    folderIds: resultList,
    folderId: resultList[0] || null, // Keep first for backwards compatibility
  };
}
