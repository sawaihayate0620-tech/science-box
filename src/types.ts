/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type StudyMode = 'normal';

export type MasteryStatus = 'unattempted' | 'failed' | 'mastered';

export interface FilePayload {
  name: string;
  mimeType: string;
  data: string; // base64 string
  strokesData?: string; // JSON-serialized vector strokes for lossless re-editing
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  attachedFile?: FilePayload | null;
  aiModelName?: string; // Name of external AI (e.g., 'ChatGPT', 'Claude', 'Google AI Studio', 'Gemini')
  questionType?: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | 'general';
}

// 「今日の復習」の間隔反復スケジュール（アイテムごとに保持し、Gist同期で共有される）
export interface ReviewState {
  stage: number;            // 「覚えた」段階 0-5（間隔 7/14/30/60/90 日に対応）
  dueAt: string;            // 次回復習日 'YYYY-MM-DD'（ローカル日付）
  lastReviewedAt: string;   // 最終復習日時 ISO（未復習の手動登録時は '')
  reviewCount: number;      // 通算復習回数
}

/** Gemini Decision によるメタ解法精査の結果（ルール1件分。同一出典問題から複数件あり得る） */
export interface DecisionRefinedItem {
  sourceProblemId: string; // ルールの出典問題
  ruleIndex: number;       // 出典問題内でのルールの順序（0始まり）
  label?: string;          // 'ルール1' など（元文にラベルがある場合）
  trigger: string;         // 合図（ルール単位に分割した見出し）
  action: string;          // 行動の見出し（無い場合は空）
  probability: number;     // 0-1: そのルールがこの問題に効く確率
  confidence: number;      // 0-1: 判定自体の自信度
}

/** 問題に保存される AI 精査キャッシュ（Gist 同期に乗る。問題文が変わると無効） */
export interface DecisionRefinement {
  judgedAt: string;        // 判定日時 ISO
  statementHash: string;   // 判定時点の問題文ハッシュ
  shapeVersion: number;    // ルール整形バージョン
  items: DecisionRefinedItem[]; // 確率降順
}

/** Gemini Decision による類題精査の結果（候補1件分） */
export interface SimilarRefinedItem {
  problemId: string;   // 候補問題
  probability: number; // 0-1: 解法の骨格が対象問題と一致する確率
  confidence: number;  // 0-1: 骨格判定自体の自信度
  askProbability: number; // 0-1: 「何を問われているか」が対象問題と一致する確率（フェーズ4c軸）
  askConfidence: number;  // 0-1: 問い判定自体の自信度
  localRank: number;   // 判定時点のローカル順位（1始まり）
}

/** 問題に保存される類題 AI 精査キャッシュ（Gist 同期に乗る。問題文・突破口が変わると無効） */
export interface SimilarRefinement {
  judgedAt: string;     // 判定日時 ISO
  contentHash: string;  // 判定時点の問題文＋突破口バンドルのハッシュ
  shapeVersion: number; // 判定整形バージョン
  items: SimilarRefinedItem[]; // 骨格×問いの確率の積の降順
}

/** 印系・気づきメモの項目（同期時は problem_marks.json へ切り分ける。v237） */
export type ProblemMarkField =
  | 'isFavorite'
  | 'isWeak'
  | 'reviewExcluded'
  | 'masteryStatus'
  | 'folderIds'
  | 'insightMemo';

export type SmallUnitStatus = 'unseen' | 'ok' | 'vague' | 'impossible';

/** 仕分け1回分。状態を上書きせず履歴として積む（v16）。 */
export interface SmallUnitReviewHistoryEntry {
  id: string;
  at: string; // ISO
  status: Exclude<SmallUnitStatus, 'unseen'>;
  dueAt: string; // 次に出す日 YYYY-MM-DD（ローカル日付）
  /** 化学の双方向めくりで、どちらの向きを仕分けたか。無い旧履歴は両向き共通 */
  direction?: 'forward' | 'reverse';
  /** その仕分けで「抜けた」と印を付けた必須ピース（v24）。旧履歴には無い */
  missedPieces?: string[];
}

/** 大問の誘導・設問連鎖の1段（v24）。順序と条件変化を持ち、単位へ結ぶ */
export interface GuidanceStep {
  id: string;
  order: number;
  label: string;
  conditionChange?: string;
  unitId?: string;
  updatedAt?: string;
  deletedAt?: string;
}

/** 化学の双方向めくり。無い旧単位は方向なし（従来通り1方向）で読める。 */
export type SmallUnitDirection = 'forward' | 'reverse' | 'both';

/**
 * 小さい単位の種類（科目ごと）。無い旧単位は種類なしで読める。
 * 化学=反応/計算、生物=部位/実験差/論述、物理=モデル化/法則条件、地学=読み始め/軸の罠。
 * 定義・問い文は lib/smallUnits.ts。
 */
export type SmallUnitKind =
  | 'reaction' | 'calculation' | 'separation' | 'apparatus' | 'graph-reading' | 'structure-isomer'
  | 'part' | 'experiment' | 'discourse' | 'pathway-arrow'
  | 'modeling' | 'law-condition' | 'physics-calculation'
  | 'reading-start' | 'axis-trap' | 'earth-chart';

/** 小さい単位が隠す場所（親素材の図の相対座標0-1。v23） */
export interface FigureRect { x: number; y: number; w: number; h: number }

/** 図の隠す場所（相対座標0-1）。素材の項目として保存・同期に乗る。 */
export interface FigureMask {
  id: string;
  x: number; y: number; w: number; h: number;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
}

/** 図のピン（相対座標0-1）。タップで注目点と読み取り手順が出る。 */
export interface FigurePin {
  id: string;
  x: number; y: number;
  label: string; // 注目点
  note: string;  // 読み取り手順
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
}

/**
 * 白図への書き込み1画（相対座標0-1の点列）。物理の力・軸・電流の向きを
 * 素材の図の上にペンで描く。素材の項目として保存・同期に乗る。
 * 削除は時刻付きの印（1手戻す・全消しも同期で伝わる）。
 */
export interface FigureStroke {
  id: string;
  points: { x: number; y: number }[];
  color?: 'black' | 'red' | 'blue';
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
}

export type ScienceSubject = '化学' | '生物' | '物理' | '地学';

/**
 * 科目別の任意項目。入力は必須にせず、値がある項目だけ表示する。
 * 旧データには無い（undefined）のが通常で、そのまま読める。
 * 項目の定義・検証は lib/subjectPayload.ts。
 */
export interface SubjectPayload {
  subject?: ScienceSubject;
  // 化学
  reaction?: string;      // 反応
  condition?: string;     // 条件
  product?: string;       // 生成物
  procedure?: string;     // 計算手順（計算単位の裏）
  verification?: string;  // 検算（計算単位の裏）
  reagent?: string;       // 系統分離の試薬（1分岐=1単位）
  precipitate?: string;   // 沈殿（系統分離の分岐先）
  colorChange?: string;   // 色変化（系統分離の分岐先）
  apparatusPart?: string; // 装置図の部位名（隠す場所で切る）
  graphPoint?: string;    // グラフの読み取り点（終点・半中和点など）
  structureKind?: string; // 構造式の種類（官能基／骨格／立体など。定義は lib/subjectPayload.ts）
  isomerKind?: string;    // 異性体の種類（構造異性体／幾何異性体／光学異性体など）
  // 生物
  part?: string;          // 部位
  control?: string;       // 対照
  difference?: string;    // 対照との差（実験単位の裏）
  discourseKeywords?: string; // 論述キーワード（実験・論述単位の裏）
  skeleton?: string;         // 論述の骨組み（順序のある短い句）
  scoringPoints?: string;    // 採点観点
  modelAnswer?: string;      // 模範解答（裏の最後に畳む）
  charLimit?: string;        // 字数（例: 120字以内）
  bioField?: string;         // 生物分野9分類（棚の絞り込み専用。定義は lib/subjectPayload.ts）
  bioChapter?: string;       // 章（任意）
  bioTheme?: string;         // テーマ（任意）
  pathwayArrow?: string;     // 代謝経路の矢印の種類（酵素／場所／生成物／調節など）
  // 物理
  law?: string;           // 法則
  applicability?: string; // 適用条件
  breakdownScene?: string; // 法則条件が崩れる場面（物理単位の裏）
  whiteDiagramType?: string; // 白図の型（波／回路／力学／グラフ／熱）
  dimensionCheck?: string;   // 単位と次元の検算（物理計算単位の裏に固定）
  figure?: string;        // 図
  // 地学
  chart?: string;         // 図表
  axis?: string;          // 軸
  axisTrap?: string;      // 軸・凡例の罠1行（裏で理由として出す）
  earthChartType?: string; // 図表の型（走時曲線／H-R図／天気図／地質柱状図）
  // 生物・地学 共通
  term?: string;          // 用語
}

/** 親（問題）にぶら下がる小さい単位。保存・同期は親問題の項目として既存経路に乗る。 */
export interface ReadingStartPin { x: number; y: number }
/** 読み始めピンの履歴1件（移した跡を消さない。v22） */
export interface ReadingStartPinHistoryEntry extends ReadingStartPin { at: string }

export interface SmallUnit {
  id: string;
  parentProblemId: string;
  prompt: string;
  answer: string;
  trap: string;
  status: SmallUnitStatus;
  /** 科目。無い旧単位は subjectPayload.subject／親の分野タグから読む */
  subject?: ScienceSubject;
  kind?: SmallUnitKind;
  direction?: SmallUnitDirection;
  subjectPayload?: SubjectPayload;
  /** 地学の読み始めピン（相対座標0-1。任意。旧単位には無い） */
  readingStartPin?: ReadingStartPin;
  /** 読み始めピンを置いた・移した履歴（旧単位には無い） */
  readingStartPinHistory?: ReadingStartPinHistoryEntry[];
  /** この単位が隠す場所（親素材の図の相対座標。無い旧単位は親の隠す場所で読む） */
  figureRect?: FigureRect;
  /** 必須ピース2〜4個（v24）。無い旧単位は科目・種類から既定を出す */
  requiredPieces?: string[];
  /** 大問の誘導での順序（v24、1始まり） */
  guidanceOrder?: number;
  /** この設問で変わる条件（v24） */
  conditionChange?: string;
  /** 仕分け履歴（v16）。無い旧単位は status と updatedAt から期限を引く */
  reviewHistory?: SmallUnitReviewHistoryEntry[];
  /** 取り消した履歴ID（同期合体で取り消しが復活しないための印） */
  reviewHistoryDeletedIds?: string[];
  /** 直近の仕分けで決まった次回日 YYYY-MM-DD。双方向は向きごとの履歴が正 */
  dueAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

/**
 * 生物の論述問題への提出記録（v15）。知識カードの仕分けとは別の棚で回す。
 * AIフィードバックは候補箱の提案とは分け、本人の答案へのコメントとして
 * ここに積む（承認済み単位は書き換えない）。削除は時刻付きの印。
 */
export interface DiscourseSubmission {
  id: string;
  answerText: string;
  submittedAt: string;
  /** 言えなかった・落とした論述キーワード（因果を含む短い句） */
  missedKeywords?: string[];
  /** 再提出の元になった提出ID（前の答案は消さずに残す。v22） */
  resubmissionOf?: string;
  /** 再提出で伏せたキーワード（落とした語だけ） */
  maskedKeywords?: string[];
  /** AIフィードバック（本人の答案へのコメント。候補箱とは別） */
  aiFeedback?: string;
  feedbackAt?: string;
  updatedAt?: string;
  deletedAt?: string;
}

export interface MathProblem {
  id: string;
  title: string;          // Default prompt excerpt or custom title
  university: string;     // University, high school exam or mock tag
  field: string;          // Math area (Probability, Calculus, Integer, ect.)
  problemText: string;
  problemFile: FilePayload | null;
  mode?: string;
  createdAt: string;
  updatedAt?: string;
  memoUpdatedAt?: string;
  isWeak: boolean;        // Mark as difficult problem
  isFavorite?: boolean;   // Mark as favorite / bookmark problem
  masteryStatus?: MasteryStatus; // Learning progress: 'unattempted' (未挑戦) | 'failed' (出来なかった/要復習) | 'mastered' (できるようになった)
  reviewState?: ReviewState; // 「今日の復習」のスケジュール（要復習は自動対象、手動追加でも設定される）
  reviewExcluded?: boolean; // 「復習から外す」で true。要復習・お気に入りでも復習候補に入らない。「復習に追加」で解除される
  decisionRefinement?: DecisionRefinement; // Gemini Decision のメタ解法精査キャッシュ（任意・オンデマンド判定時のみ）
  similarRefinement?: SimilarRefinement; // Gemini Decision の類題精査キャッシュ（任意・オンデマンド判定時のみ）
  folderId?: string | null; // Legacy primary folder ID (kept for backwards compatibility)
  folderIds?: string[];     // IDs of all folders this problem belongs to (multiple folders supported)
  
  // Results populated by Gemini (Thinking Installation Manual)
  analysisResult?: string;
  breakthroughPoint?: string; // Breakthrough point extracted for Instant Quiz
  strategyAndBreakthrough?: string; // 本番戦略と突破口：合否を分ける初手の一歩
  metaSolutionRule?: string; // 💎 6. 【一生モノの武器にする「抽象化メタ解法ルール」】
  
  // Follow-up chat thread
  chatHistory: ChatMessage[];
  
  // Personal takeaways & custom study insights logged by the user
  insightMemo?: string;
  insightMemoFile?: FilePayload | null;
  /** 印系・気づきメモの項目ごとの最終変更時刻（合体は項目ごとに新しい方が勝つ） */
  marksUpdatedAt?: Partial<Record<ProblemMarkField, string>>;
  smallUnits?: SmallUnit[];
  /** 科目別の任意項目（値がある時だけ表示。旧データには無い） */
  subjectPayload?: SubjectPayload;
  /** subjectPayload の最終変更時刻。同期合体はこの時刻で新しい方を取る（全消しも伝わる） */
  subjectPayloadUpdatedAt?: string;
  /** 図の隠す場所・ピン（相対座標。旧データには無い） */
  figureMasks?: FigureMask[];
  figurePins?: FigurePin[];
  /** 白図への書き込み（ペンの画。相対座標。旧データには無い） */
  figureStrokes?: FigureStroke[];
  /** 解説側の図（正解図）。素材の図の上に半透明で重ねる切替用。既定は隠す。旧データには無い */
  answerFigureFile?: FilePayload | null;
  /** answerFigureFile の最終変更時刻。同期合体はこの時刻で新しい方を取る（消去も伝わる） */
  answerFigureUpdatedAt?: string;
  /** 白紙出力から戻した写真（化学・物理。元の問題に紐づく。旧データには無い。v25） */
  whiteOutputPhotoFile?: FilePayload | null;
  /** whiteOutputPhotoFile の最終変更時刻。同期合体はこの時刻で新しい方を取る（消去も伝わる） */
  whiteOutputPhotoUpdatedAt?: string;
  /** 生物の論述提出記録（旧データには無い） */
  discourseSubmissions?: DiscourseSubmission[];
  guidanceChain?: GuidanceStep[];
  guidanceChainUpdatedAt?: string;
}

/** AI添削（Google AI Studio）の結果を問題ごとに切り分けたセクション */
export interface CorrectionSection {
  problemId: string;      // 対応する問題ID（第N問 → problemIds[N-1]。対応付けできない場合は ''）
  heading: string;        // 元の見出し行（例: 「第1問 北大2023 第3問」）
  transcription: string;  // 手書きメモの書き起こし（「メモの書き起こし」節の内容）。本番セットでは答案の書き起こし
  body: string;           // 書き起こし以外の添削本文（判定・良い点・改善点・模範設計図など）。本番セットでは採点本文
  score?: number;         // 本番セット採点の点数（30点満点。kind='exam-set' の採点取り込みでのみ付く）
  // 本番セット専用: メモ評価（ブラインド）は採点とは別枠で保持する。
  // 採点取り込みでメモ評価が上書き・混在しないための分離フィールド。
  memoTranscription?: string; // 本番セット: メモの書き起こし
  memoBody?: string;          // 本番セット: メモ評価の本文
  qaLog?: ChatMessage[];  // この問題の添削への質問ログ（外部AIとのQ&A、問題解説ページと同形式）
}

/** 添削レコードに紐づく写真の参照（実データは専用Gistファイル correction_media_<recordId>.json に分離保存） */
export interface CorrectionMediaRef {
  gistFileName: string;   // 写真実データが入っている Gist ファイル名
  name: string;           // 写真ファイル名
  byteSize: number;       // 圧縮後 JPEG の推定バイト数
  // 写真の種類（本番セットでメモと解答用紙が混ざらないよう、取り込み時に付ける）
  group?: 'memo' | 'answer' | 'other';
  label?: string;         // 表示用ラベル（例: 「メモ（5問分）の写真」「第3問の答案写真」）
  problemId?: string;     // 答案写真の場合の対象問題ID
}

export type CorrectionMediaStatus = 'none' | 'synced' | 'local-only' | 'failed' | 'failed-lost';

/** 添削保存の結果。写真のクラウド保存が失敗した時は理由も返す（v410） */
export interface CorrectionSaveResult {
  status: CorrectionMediaStatus;
  /** 写真アップロード失敗の理由（HTTP状態など）。成功時は undefined */
  mediaError?: string;
}

/** AI添削の保存レコード（15・20分メモ演習のセッション添削 / 単問のガチ解き添削 共通） */
export interface CorrectionRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  kind: 'memo-exercise' | 'single' | 'exam-set';
  problemIds: string[];
  rawText: string;        // 貼り付けられた AI 出力の全文（パースに失敗しても原文は失わない）
  sections: CorrectionSection[];
  overallText?: string;   // 「全体講評」セクション。本番セットでは最後の全体講評専用（メモ評価のまとめは入れない）
  memoOverallText?: string; // 本番セット専用: メモ評価の最後のまとめ（「## 全体講評」見出しで返ってくるが、最終の全体講評とは別物）
  memoRecordId?: string;  // 本番セット専用: 分けて保存したメモ評価レコード（メモの保管庫側）の ID
  sourceExamRecordId?: string; // メモの保管庫側専用: このメモ評価が属する本番セットのレコード ID
  qaLog?: ChatMessage[];  // 記録全体（全体講評など）への質問ログ（外部AIとのQ&A）
  media: CorrectionMediaRef[];
  mediaStatus: CorrectionMediaStatus;
  driveUrl?: string;      // 原稿（紙・原寸）の Google Drive リンク（任意。セッション用フォルダのリンク想定）
}

export interface ProblemFolder {
  id: string;
  name: string;               // フォルダ名（例: 「北大理系 過去問演習」）
  color: string;              // 識別カラー（blue, emerald, amber, rose, indigo, purple, etc.）
  description?: string;       // フォルダの説明や目標
  createdAt: string;
  updatedAt: string;
  order?: number;             // フォルダの並び順インデックス
}

export interface CrossNoteTheme {
  id: string;
  name: string;               // テーマ名（例: 「限界試薬」「対照実験」「保存量」）
  order: number;              // 並び順
  isCollapsed?: boolean;      // 折りたたみ状態
  createdAt: string;
  updatedAt: string;
}

/**
 * 経験則カード間の関係性タイプ（5大関係）
 */
export type HeuristicRelationType =
  | 'similar'       // 類似する（同型思考・別アプローチ）
  | 'application'   // 応用である（発展・一般化）
  | 'prerequisite'  // 前提となる（基礎定石・必要条件）
  | 'contrast'      // 対立する（対比・トレードオフ・二者択一）
  | 'exception';    // 例外である（反例・適用不能パターン・落とし穴）

/**
 * 経験則カード間の関係エッジ定義（一方向有向エッジ・将来用）
 */
export interface HeuristicCardRelation {
  id: string;                          // 関係性ID (rel_...)
  targetCardId: string;                // 相手先カードのグローバルID（hrc_...）
  relationType: HeuristicRelationType; // 5大関係性
  description?: string;                // 関係性の理由・思考メモ（任意）
  createdAt: string;
}

export interface HeuristicRuleCard {
  id: string;                          // グローバル一意ID (hrc_[uuid])
  noteId: string;                      // 作成元の親ノートID（永続化上の所属）
  referencedNoteIds?: string[];        // 将来用: 他のまとめノートからの参照ID配列
  themeId?: string | null;             // 所属するテーマID（nullまたは未定義時は「未分類」）
  title: string;                       // 経験則カードのタイトル（例: 「過不足を先に判定する」）
  content: string;                     // 本文（Markdown / LaTeX数式 / 改行対応）
  relatedProblemIds: string[];         // このカード固有の関連問題ID配列（手動登録）
  
  // 将来の関係性拡張用フィールド（段階Bではオプショナル・一方向エッジとして保持）
  relations?: HeuristicCardRelation[]; // 他カードへの有向関係性リスト

  // 将来の箇条書き変換追跡用予約フィールド（段階Bでは機能実装せず型定義のみ）
  sourceBulletHash?: string;           // 元箇条書きから変換された場合の追跡ハッシュ（二重登録防止）
  originalBulletRawText?: string;      // 元の箇条書きの生テキスト（取り消し復元用）
  originalBulletIndex?: number;        // 元の出現インデックス（取り消し復元用）
  
  order?: number;                      // 並び順インデックス
  createdAt: string;
  updatedAt: string;
}

/**
 * 新規カード作成時の入力データ
 */
export interface CreateHeuristicCardInput {
  title: string;
  content: string;
  themeId?: string | null;
  relatedProblemIds?: string[];
  order?: number;
}

/**
 * カード更新時の変更可能フィールド（id, noteId, createdAt は変更不可）
 */
export interface UpdateHeuristicRuleCardInput {
  title?: string;
  content?: string;
  themeId?: string | null;
  relatedProblemIds?: string[];
  order?: number;
}

/**
 * 経験則ノートの下に紐づけるチートシート
 * （プロンプト付き出力で生成したシート等を、ノート単位で保存・表示するための子データ）
 */
export interface LinkedCheatSheet {
  id: string;
  title: string;
  content: string; // チートシート本文（Markdown / LaTeX数式対応）
  createdAt: string;
  updatedAt: string;
}

/**
 * コメントへの対応の記録（v349〜）。対応済みになった時にコメント自体へ残し、
 * 提案履歴が整理されても「どの質問に、どう対応したか」がノートで見える。
 * changedLines は先頭8行まで（各200字まで）、linkChanges は8グループまで。
 */
export interface NoteCommentResolution {
  at: string;
  proposer: string;
  reason: string;
  summary: string;
  proposalId?: string;
  /** 本人が自分で対応済みにした時 true */
  manual?: boolean;
  changedLines?: string[];
  changedLineCount?: number;
  linkChanges?: { anchorText: string; problemIds: string[] }[];
}

/**
 * ノートへの提案反映の記録（v349〜）。コメントに紐づかない変更も
 * 「コメントへの対応」欄に「このノートへの変更」として出すため、ノート側に
 * 直近20件まで残す。提案IDの和集合でマージする。
 */
export interface NoteProposalChangeRecord {
  proposalId: string;
  at: string;
  proposer: string;
  reason: string;
  summary: string;
  changedLines?: string[];
  changedLineCount?: number;
  linkChanges?: { anchorText: string; problemIds: string[] }[];
}

/**
 * 経験則ノート本文へのコメント（v321〜）。
 * 分かりにくい箇所を選択して付け、Museが後で読んで書き直し提案を出す材料にする。
 * quoteText は選択した表示テキスト、anchorBefore/After は前後の文脈（位置特定用）。
 * 削除は deletedAt を付けた記録自体を残す（古い端末のマージで復活させないため）。
 */
export interface NoteComment {
  id: string;
  /**
   * 'note' = ノート自体へのコメント（v322〜。quoteText は空）。
   * 無い／'quote' = 本文の選んだ箇所へのコメント（v321〜）。
   */
  scope?: 'note' | 'quote';
  quoteText: string;
  anchorBefore?: string;
  anchorAfter?: string;
  /** コメント本文（ワンタップ時は「分かりにくい」） */
  text: string;
  status: 'open' | 'resolved';
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  /** 対応の記録（v349〜）。未対応に戻しても過去の対応として残る */
  resolution?: NoteCommentResolution;
}

/**
 * 箇条書きグループ（頭の行＋その下の👆行）への問題紐付け（v321〜）。
 * anchorText はグループ頭の行の原文。anchorBefore/After は前後のグループ頭の行
 * （同じ頭の行が複数ある時の見分け用）。本文を書き換えて頭の行が変わっても、
 * 似た行へ寄せて追随する（lib/noteAnnotations.ts）。削除は deletedAt で残す。
 */
export interface NoteBulletGroupLink {
  id: string;
  anchorText: string;
  anchorBefore?: string;
  anchorAfter?: string;
  problemId: string;
  addedBy?: 'user' | 'muse';
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface CrossProblemNote {
  id: string;
  title: string;              // メモのタイトル（例: 「動くものが2つ以上ある時の絶対ルール」）
  description?: string;       // まとめノートの説明文
  field?: string;             // 科目（例: 「化学」「生物」「物理」「地学」「全般」）
  content: string;            // ユーザー自身の言葉でまとめた経験則・教訓（Markdown / LaTeX数式対応・元データ完全保持）
  category?: string;          // 分野・カテゴリ（単一または複数タグのJSON/カンマ文字列）
  categories?: string[];      // 複数分野タグ配列（最大3つまで）
  attachedFile?: FilePayload | null; // 手書きノート・計算用紙の写真（画像データ）
  relatedProblemIds: string[]; // このまとめノート全体の関連問題ID配列（元データ完全保持）
  chatHistory?: ChatMessage[]; // 外部AIとの質疑応答・例外検証ログ
  isPinned?: boolean;          // 最上部ピン留めフラグ
  directWriteAllowed?: boolean; // 書き込み許可（v199〜）: true のノートへの提案は受信箱で自動反映される
  fieldGroup?: string;         // 一覧の所属グループ（v205〜）: 分野名または「共通」。未指定ならタイトルから自動判定（lib/noteFieldGroups.ts）

  // 独立カード・テーマ管理（段階的移行・後方互換）
  themes?: CrossNoteTheme[];
  cards?: HeuristicRuleCard[];
  linkedSheets?: LinkedCheatSheet[]; // このノートの下に紐づけたチートシート
  convertedBulletHashes?: string[]; // 変換済み箇条書きのハッシュ配列
  noteComments?: NoteComment[]; // 本文／ノート自体へのコメント（v321〜／全体はv322〜）
  bulletGroupLinks?: NoteBulletGroupLink[]; // 箇条書きグループごとの問題紐付け（v321〜）
  recentProposalChanges?: NoteProposalChangeRecord[]; // 提案反映の記録・直近20件（v349〜）

  createdAt: string;
  updatedAt: string;
}

export interface TriggerCard {
  id: string;
  trigger: string;         // 表: 問題文のサイン・条件（例: 2変数が動く最大・最小）
  action: string;          // 裏: 取るべき初手・鉄則（例: 物質量の表で限界試薬を確定）
  trap?: string;           // 裏: やってはいけない悪手・落とし穴（任意）
  category: string;        // 分野（化学、生物、物理、地学、全般等、またはJSON文字列）
  categories?: string[];   // 複数分野タグ配列（問題解説と同じタグマスターから最大3つまで選択可能）
  mastered: boolean;       // 習得済みフラグ（「覚えた」/「まだ」）
  createdAt: string;
  updatedAt: string;
}

export interface SolutionTheme {
  id: string;
  title: string;                // 解法テーマ・タイトル（例: 「過不足を先に判定する」/「対照実験の切り分け」）
  themeTitle?: string;          // 互換性のためのエイリアス
  content: string;              // 定石・解法手順・アルゴリズム・場合分け・答案作成上の注意点（Markdown / LaTeX数式対応）
  category?: string;            // 分野・カテゴリ（単一または複数タグのJSON/カンマ文字列）
  categories?: string[];        // 複数分野タグ配列（最大3つまで選択可能）
  attachedFile?: FilePayload | null; // 手書き答案・解法メモ・チャートの写真
  relatedProblemIds: string[];  // 該当する登録過去問のID配列
  chatHistory?: ChatMessage[];  // 外部AIとの質疑応答・解法検証ログ
  isPinned?: boolean;           // 最上部ピン留めフラグ
  reviewState?: ReviewState;    // 「今日の復習」のスケジュール
  createdAt: string;
  updatedAt: string;

  // 従来の構造化フィールド（後方互換性用・任意）
  questionOverview?: string;
  algorithmFlow?: string;
  typeBranches?: string;
  pointAndTraps?: string;
}

