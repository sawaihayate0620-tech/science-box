/**
 * 入り口の形式チェック（Zod スキーマ）
 *
 * 目的: バックアップ復元・Gist 読込など「外からデータが入ってくる入り口」で、
 * 壊れた要素が既存データを上書き・全消しする事故を防ぐ。
 *
 * 方針（データ事故を起こさないための絶対条件）:
 * - 実データ（君の問題ぜんぶ1,706問）は歴史的に形がバラついている。
 *   厳しすぎるスキーマで正常な実データを弾くこと自体がデータ事故になるため、
 *   スキーマは意図的に緩く作る:
 *   - 必須は id（文字列・非空）だけ。それ以外は「あれば型が合っていること」だけを見る。
 *   - 未知のフィールドは落とさない（looseObject でそのまま通す）。
 *   - 列挙型（masteryStatus 等）は文字列として緩く受ける（値の正規化は既存処理の役目）。
 *   - ネストした配列の中身（chatHistory の要素など）は深く検証しない。
 *     中身の型違いで親ごと落とす方が実害が大きいため、配列であることだけを見る。
 * - 検証は「弾く」ではなく「仕分ける」: partitionValid が要素ごとに検証し、
 *   不正な要素だけを除外して、正しい要素は必ず通す。
 *   検証失敗を理由にコレクション全体を空に差し替える経路は作らない。
 * - 除外が起きたら console.warn で件数と理由（先頭数件）を見えるようにする。
 */

import { z } from 'zod';
// スキーマが対象とする型: MathProblem / ProblemFolder / CrossProblemNote /
// TriggerCard / SolutionTheme / CorrectionRecord（src/types.ts）と
// SubconsciousMemo（src/hooks/useSubconsciousMemos.ts）。
// 呼び出し側は partitionValid<対象の型>(スキーマ, 配列, ラベル) の形で使う。

const optString = z.string().optional();
const optBoolean = z.boolean().optional();
const optStringArray = z.array(z.string()).optional();

const filePayloadSchema = z.looseObject({
  name: optString,
  mimeType: optString,
  data: optString,
  strokesData: optString,
});

const optFilePayload = z.union([filePayloadSchema, z.null()]).optional();

/** 問題（MathProblem）。必須は id のみ。 */
export const mathProblemSchema = z.looseObject({
  id: z.string().min(1),
  title: optString,
  university: optString,
  field: optString,
  problemText: optString,
  problemFile: optFilePayload,
  insightMemoFile: optFilePayload,
  mode: optString,
  createdAt: optString,
  updatedAt: optString,
  memoUpdatedAt: optString,
  isWeak: optBoolean,
  isFavorite: optBoolean,
  reviewExcluded: optBoolean,
  masteryStatus: optString,
  folderId: z.union([z.string(), z.null()]).optional(),
  folderIds: optStringArray,
  chatHistory: z.array(z.unknown()).optional(),
  analysisResult: optString,
  breakthroughPoint: optString,
  strategyAndBreakthrough: optString,
  metaSolutionRule: optString,
  insightMemo: optString,
  marksUpdatedAt: z.record(z.string(), z.string()).optional(),
  // 科目別の任意項目。形が壊れていても問題ごと落とさず、取り込み側の
  // sanitizeSubjectPayload で項目だけ落とす。旧データには無い。
  subjectPayload: z.unknown().optional(),
  subjectPayloadUpdatedAt: optString,
  smallUnits: z.unknown().optional(),
  figureMasks: z.unknown().optional(),
  figurePins: z.unknown().optional(),
  figureStrokes: z.unknown().optional(),
  // 解説側の図（正解図）。形が壊れていても問題ごと落とさず、取り込み側で項目だけ落とす。
  answerFigureFile: z.unknown().optional(),
  answerFigureUpdatedAt: optString,
  whiteOutputPhotoFile: z.unknown().optional(),
  whiteOutputPhotoUpdatedAt: optString,
  discourseSubmissions: z.unknown().optional(),
  guidanceChain: z.unknown().optional(),
  guidanceChainUpdatedAt: optString,
});

export const problemFolderSchema = z.looseObject({
  id: z.string().min(1),
  name: optString,
  color: optString,
  description: optString,
  createdAt: optString,
  updatedAt: optString,
  order: z.number().optional(),
});

export const crossProblemNoteSchema = z.looseObject({
  id: z.string().min(1),
  title: optString,
  description: optString,
  field: optString,
  content: optString,
  category: optString,
  categories: optStringArray,
  relatedProblemIds: optStringArray,
  isPinned: optBoolean,
  directWriteAllowed: optBoolean,
  createdAt: optString,
  updatedAt: optString,
});

export const triggerCardSchema = z.looseObject({
  id: z.string().min(1),
  trigger: optString,
  action: optString,
  trap: optString,
  category: optString,
  categories: optStringArray,
  mastered: optBoolean,
  createdAt: optString,
  updatedAt: optString,
});

export const solutionThemeSchema = z.looseObject({
  id: z.string().min(1),
  title: optString,
  themeTitle: optString,
  content: optString,
  category: optString,
  categories: optStringArray,
  relatedProblemIds: optStringArray,
  isPinned: optBoolean,
  createdAt: optString,
  updatedAt: optString,
});

export const correctionRecordSchema = z.looseObject({
  id: z.string().min(1),
  createdAt: optString,
  updatedAt: optString,
  kind: optString,
  problemIds: optStringArray,
  rawText: optString,
  sections: z.array(z.unknown()).optional(),
  media: z.array(z.unknown()).optional(),
  mediaStatus: optString,
});

export const subconsciousMemoSchema = z.looseObject({
  id: z.string().min(1),
  text: optString,
  category: optString,
  priority: optString,
  isMastered: optBoolean,
  // 実データでは数値。旧形式の文字列も弾かないよう両方受ける。
  createdAt: z.union([z.number(), z.string()]).optional(),
  updatedAt: z.union([z.number(), z.string()]).optional(),
});

export interface RejectedElement {
  index: number;
  /** 要素が持っていた id（文字列の場合のみ。診断用） */
  id?: string;
  reasons: string[];
}

export interface PartitionResult<T> {
  valid: T[];
  rejected: RejectedElement[];
}

/**
 * 配列を要素ごとに検証して仕分ける。
 * - 不正な要素だけを rejected に入れ、正しい要素は valid にそのまま通す。
 * - 入力が配列でない場合は valid 空・rejected 空を返す（呼び出し側の既存ガードに任せる）。
 *   検証側が勝手に例外を投げて取り込み全体を止めることはしない。
 * - 除外があれば console.warn で件数と理由の要約を出す。
 */
export function partitionValid<T>(
  schema: z.ZodType,
  items: unknown,
  label: string,
): PartitionResult<T> {
  if (!Array.isArray(items)) {
    if (items !== undefined && items !== null) {
      console.warn(`[DataSchema] ${label}: 配列ではない入力のため検証をスキップしました`);
    }
    return { valid: [], rejected: [] };
  }
  const valid: T[] = [];
  const rejected: RejectedElement[] = [];
  items.forEach((item, index) => {
    const result = schema.safeParse(item);
    if (result.success) {
      valid.push(result.data as T);
    } else {
      const rawId =
        item && typeof item === 'object' && typeof (item as any).id === 'string'
          ? (item as any).id
          : undefined;
      rejected.push({
        index,
        id: rawId,
        reasons: result.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
      });
    }
  });
  if (rejected.length > 0) {
    console.warn(
      `[DataSchema] ${label}: ${items.length}件中${rejected.length}件を形式不正で除外しました`,
      rejected.slice(0, 5),
    );
  }
  return { valid, rejected };
}
