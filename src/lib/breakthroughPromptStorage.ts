/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BreakthroughAnalysisMode = 'theme' | 'discovery';
export type BreakthroughClassificationAxis = 'university' | 'field' | 'solution' | 'technique' | 'thought_process';

export const BREAKTHROUGH_AXIS_LABELS: Record<BreakthroughClassificationAxis, string> = {
  university: '大学別（志望校・出題大学の傾向や難易度帯による技法の選択傾向）',
  field: '分野別（化学の反応・計算、生物の図・用語・論述、物理の法則の適用条件・図、地球科学の図表・用語など科目固有の技法群）',
  solution: '解法別（反応式から追う vs 物質量で追う、図から読む vs 用語から追う、法則から立てる vs 保存量で見る等のアプローチ別）',
  technique: '技法別（物質量換算、単位・有効数字処理、図の部位対応、対照実験の切り分け、保存量の選択、図表の読み順等の具体的技法）',
  thought_process: '思考過程別（着眼・違和感の察知、初手の一歩、計算の見通し、手詰まり時の撤退判断）',
};

export const BREAKTHROUGH_AXIS_SHORT_LABELS: Record<BreakthroughClassificationAxis, string> = {
  university: '大学別',
  field: '分野別',
  solution: '解法別',
  technique: '技法別',
  thought_process: '思考過程別',
};

export interface BreakthroughPromptHistoryItem {
  id: string;
  timestamp: string;
  name: string;
  content: string;
  memo?: string;
  origin?: string;
}

export interface BreakthroughCustomPrompt {
  id: string;
  name: string;
  description?: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  isDefault?: boolean;
  origin?: string; // e.g. "システム標準", "ChatGPTによる改善", "Museによる改善", "手動編集"
  memo?: string;   // e.g. "はさみうち特化・発動条件を強化"
  history?: BreakthroughPromptHistoryItem[]; // Lightweight backup (up to 10 entries)
}

export interface StoredBreakthroughPromptData {
  version: 1;
  activePromptId: string;
  prompts: BreakthroughCustomPrompt[];
}

export const BREAKTHROUGH_PROMPT_STORAGE_KEY = 'science_breakthrough_prompts_v1';
export const BREAKTHROUGH_PROMPT_UPDATED_EVENT = 'science_breakthrough_prompt_updated';
export const DEFAULT_BREAKTHROUGH_PROMPT_ID = 'default_standard';

/**
 * 初期標準プロンプトの本文テンプレート
 * {{ANALYSIS_CONFIG}}, {{COUNT}}, {{HEADER_LINE}}, {{AXES_SHORT}} 等の動的プレースホルダーを含む
 */
/**
 * 旧標準プロンプト（v2）の本文。移行判定専用：保存済み標準プロンプトの本文が
 * これと完全一致する場合にだけ「未編集」とみなして新版へ自動移行する。
 */
const PREVIOUS_DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE = `
あなたは大学入試数学の超一流ストラテジスト兼指導者です。

以下の【理科問題データセット（全{{COUNT}}問）】には、受験生が実際に演習し記録した問題データが格納されています。
※本データセットはデータ軽量化および思考密度向上のため、【模範解答の全計算過程・答案全文】は完全に省略されており、思考コア5項目（problem, breakthrough, thoughtProcess, alternativeSolutions, metaSolutionRule）を中心に構成されています。

================================================================================
【目的と分析モード】

{{ANALYSIS_CONFIG}}

================================================================================
【分量と密度のルール（最優先）】
このチートシートは「試験直前に短時間で読み切れる密度」が命です。以下を厳守してください：
- 全体の分量は最大でも約6,000字を目安とし、前置き・挨拶・一般論・同じ内容の繰り返しは一切書かない。
- 1文は短く、1行に1つの内容だけ。修飾を削り、体言止めや短い断定で書く。
- データから読み取れないことは書かない。「未登録」の項目は推測で埋めず、その技法・観点自体を省略する。
- 各セクションの上限（技法数・件数・行数）を守る。上限を超えそうな場合は、重要度の低いものから削る。

================================================================================
【最重要ルール：技法の重要度判定基準（4大基準）】
出現頻度や問題数はあくまで「参考」にとどめてください。技法の重要度は以下の4大基準に基づいて客観的に判定・重み付けしてください：
1. 【突破力】: 問題の急所・難所を直接こじ開ける決定打となるか（合否を分ける勝負手か）
2. 【汎用性】: 類似の他大学・初見の未知問題に応用可能な普遍性を持っているか
3. 【判断価値】: なぜその技法を選ぶべきか、発動条件・分岐基準が明瞭であるか
4. 【接続性】: 前処理から主技法、結論へと美しく連鎖し、前後の思考プロセスと有機的につながっているか

================================================================================
【実データとAI補足の厳格な峻別ルール】
1. 【登録問題由来】の明記:
   - 登録データ（問題文、突破口、脳内実況、別解、メタ解法ルール）に基づく知見・実戦例には、必ず【登録問題由来: No.X (出典)】のように明記してください。登録問題の情報を第一根拠とします。
2. 【AI補足】の扱い:
   - データに裏付けのない技法は、体系図（①）に【AI補足】と明記して1行だけ名前を置くにとどめ、②③では扱わないでください。AIの知見で本文を膨らませないこと。
3. 模範解答全文の再投入禁止:
   - 模範解答の長大な計算過程や数式の羅列を再展開しないでください。本番で即座に引き出せる「着眼・判断・実行・落とし穴・教訓」に集中してください。

================================================================================
【出力構成】
以下の5大セクション構成で出力してください。数式はKaTeX / LaTeX形式（$ ... $ を基本とし、必要な場合のみ $$ ... $$）を用いてください。
表（テーブル）とコードブロックは使わないでください。階層はすべて箇条書きのインデント（半角スペース2つで1段）で表してください。

# 🗺️ 入試数学 本番戦略＆抽象化メタ解法 体系化チートシート
{{HEADER_LINE}}

## ① 技法の体系図
- 入れ子の箇条書きだけで構成すること（表・罫線文字・コードブロック禁止）。
- 1段目：技法のグループ（分野・軸に沿った分類）。2段目：各技法。3段目：その技法の要点を、次の型で各1行ずつ：
  - 合図：問題文のどの形・言葉で発動するか
  - 前処理：主技法の前に済ませる変形・確認
  - 主技法：急所の一手
  - 到達点：それで何が言えるようになるか
- 【登録問題由来: No.X】は技法の行末に付け、【AI補足】の技法は3段目を作らず1行で終える。

## ② 実戦攻略
- 扱う技法は、4大基準で選んだ上位7つまで。それ以外は①の記載で完結させ、ここで繰り返さない。
- 分類軸（{{AXES_SHORT}}）に沿って技法を並べ、各技法は以下の5項目を各1〜2行で：
  1. 【発動トリガー】: 問題文のどのキーワード・条件・数式形状が合図か
  2. 【前提チェック】: 適用前の必須確認（定義域、存在条件、対称性等）
  3. 【実行ステップ】: 答案の1行目から着地点までの具体アクション
  4. 【落とし穴】: 陥りやすいミス・減点ポイント・泥沼化の兆候
  5. 【使い分け】: 似た別解法との分岐基準と、手詰まり時の転換先
- 同じ内容を①と重ねて書かない（②は運用の詳細、①は地図）。

## ③ 実戦例（登録問題を第一の実戦例として提示）
- ②で扱った技法ごとに最大1件。最も急所が際立つ登録問題を選ぶ（出典は分散させる）。
- 各例は次の3行だけで構成：
  - 【No.X [大学名・年度]】
  - 適用場面：なぜこの問題でその技法が効いたか（1行）
  - 教訓：初見問題へ転用できる一言（1行）【登録問題由来】

## ④ 本番判断フロー（最初の60秒）
- 未知の問題を見た最初の60秒の動きだけを書く。技法の詳細は書かない（②と重複させない）。
- 最大8項目の箇条書きで、「何を見る → 何を確認 → どの分岐で何を選ぶ」の順序と分岐だけを示す。

## ⑤ 直前チェックリスト
- 最大10項目、1項目1行の箇条書きのみ。
- 必須トリガーと初手、忘れがちな前提条件・境界値、やってはいけない典型的な悪手、の3観点から。
`;

export const DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE = `
あなたは大学入試理科（化学・生物・物理・地学）の超一流ストラテジスト兼指導者です。科目ごとに見る所を変えること。化学は反応・物質量・単位・有効数字、生物は図・用語・実験の対照、物理は法則の適用条件・図・保存量、地学は図表の読み順・軸。

以下の【理科問題データセット（全{{COUNT}}問）】には、受験生が実際に演習し記録した問題データが格納されています。
※本データセットはデータ軽量化および思考密度向上のため、【模範解答の全計算過程・答案全文】は完全に省略されており、思考コア5項目（problem, breakthrough, thoughtProcess, alternativeSolutions, metaSolutionRule）を中心に構成されています。

================================================================================
【目的と分析モード】

{{ANALYSIS_CONFIG}}

================================================================================
【位置づけ：経験則ノートの下位階層（最優先）】
このチートシートは、受験生本人の「経験則ノート」の下位階層です。
- 経験則ノート＝最上位の層。1行ルールだけが並ぶ（例：「【分母に積・分子に導関数】を見たら→対数積分へ持ち込め！」）。
- このシート＝その真下の層。各ルールの下に、根拠と運用の詳細をインデントでぶら下げる。
したがって全セクションを通じて、次の2層構造を厳守してください：
- 上段（ルール行）：経験則ノート文法の1行。「短い技法名：【合図】→行動」で書き、必要なら「⇒到達点」を足す。目安は数式を除いて60字以内。命令形・断定で短く、この行だけで意味が完結すること。
- 下段（詳細行）：ルール行の真下にインデントしてぶら下げる。前処理・落とし穴・使い分けを各1行まで。ルール行の言い換え・繰り返しは禁止（下段はルール行に無い情報だけを書く）。データに無い項目は作らない。
上段だけを抜き出して読めば経験則ノートになり、下段まで読めば根拠と運用が分かる。それがこのシートの設計です。

================================================================================
【分量と密度のルール（最優先）】
- 全体の分量は最大でも約3,000字を目安とし、前置き・挨拶・一般論は一切書かない。
- 1行に1つの内容だけ。修飾を削り、体言止めや短い断定で書く。
- データから読み取れないことは書かない。推測で埋めず、その項目自体を省略する。
- 各セクションの上限は「埋める目標」ではなく「超えない上限」。超えそうな場合は重要度の低いものから削る。

================================================================================
【最重要ルール：技法の重要度判定基準（4大基準）】
出現頻度や問題数はあくまで「参考」にとどめてください。技法の重要度は以下の4大基準に基づいて客観的に判定・重み付けしてください：
1. 【突破力】: 問題の急所・難所を直接こじ開ける決定打となるか（合否を分ける勝負手か）
2. 【汎用性】: 類似の他大学・初見の未知問題に応用可能な普遍性を持っているか
3. 【判断価値】: なぜその技法を選ぶべきか、発動条件・分岐基準が明瞭であるか
4. 【接続性】: 前処理から主技法、結論へと美しく連鎖し、前後の思考プロセスと有機的につながっているか

================================================================================
【実データとAI補足の厳格な峻別ルール】
1. 【登録問題由来】の明記:
   - 登録データ（問題文、突破口、脳内実況、別解、メタ解法ルール）に基づく知見には根拠を示す。ただし出典はルール行の行末に代表1件だけ【登録問題由来: No.X】と書く。問題番号の全件列挙は禁止。
2. 【AI補足】の扱い:
   - データに裏付けのない技法は、①に【AI補足】と明記してルール行1行だけを置くにとどめ、下段を作らない。②③では扱わない。AIの知見で本文を膨らませないこと。
3. 模範解答全文の再投入禁止:
   - 模範解答の長大な計算過程や数式の羅列を再展開しないでください。本番で即座に引き出せる「着眼・判断・実行・落とし穴・教訓」に集中してください。

================================================================================
【出力構成】
以下の3セクション構成で出力してください。数式はKaTeX / LaTeX形式（$ ... $ を基本とし、必要な場合のみ $$ ... $$）を用いてください。
表（テーブル）とコードブロックは使わないでください。階層はすべて箇条書きのインデント（半角スペース2つで1段）で表してください。

# 🗺️ 入試理科 本番戦略＆抽象化メタ解法 体系化チートシート
{{HEADER_LINE}}

## ① 技法体系（経験則ノートの下位階層）
- 入れ子の箇条書きだけで構成すること（表・罫線文字・コードブロック禁止）。
- 1段目：技法のグループ（分類軸（{{AXES_SHORT}}）に沿った分類）。
- 2段目：ルール行（上段）。「短い技法名：【合図】→行動 ⇒到達点」の1行で書き、行末に【登録問題由来: No.X】（代表1件のみ）を付ける。
- 3段目：詳細行（下段）。次のうちデータにあるものだけを、各1行まで：
  - 前処理：主技法の前に済ませる変形・確認
  - 落とし穴：陥りやすいミス・減点ポイント・泥沼化の兆候
  - 使い分け：似た技法との分岐基準、手詰まり時の転換先
- 詳細行のない技法はルール行だけで終える（それで完結させる）。
- 特定の技法に紐づかない共通の前提・悪手は、最後に「共通」というグループを置き、同じ2層構造（ルール行＋必要な詳細行）で書く。チェックリストとして別セクションにしない。

## ② 実戦例（登録問題を第一の実戦例として提示）
- ①の上位技法から最大7件、1技法1件まで。最も急所が際立つ登録問題を選び、出典は分散させる。
- 各例は1行だけ：「【No.X [大学名・年度]】合図→効いた技法。教訓：初見問題へ転用できる一言」の形で書き、末尾に【登録問題由来】を付ける。

## ③ 本番判断フロー（最初の60秒）
- 未知の問題を見た最初の60秒の動きだけを書く。技法の詳細は書かない（①と重複させない）。
- 最大8項目、1項目1行、ルール行と同じ短さで。「何を見る → 何を確認 → どの分岐で何を選ぶ」の順序と分岐だけを示す。
`;

/**
 * 初期標準プロンプトオブジェクト
 */
export function createDefaultBreakthroughPrompt(): BreakthroughCustomPrompt {
  return {
    id: DEFAULT_BREAKTHROUGH_PROMPT_ID,
    name: '標準：本番戦略＆抽象化メタ解法 体系化チートシート',
    description: '思考コア5項目と4大重要度基準（突破力・汎用性・判断価値・接続性）に基づく標準プロンプト（改訂版：経験則ノートの下位階層として2層構造化、上段は1行ルール＋下段に詳細、全体約3,000字目安）',
    content: DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
    isDefault: true,
    origin: 'システム標準',
    memo: '大学入試理科 本番戦略＆抽象化メタ解法 標準構成',
    history: [],
  };
}

/**
 * ローカルストレージからプロンプト一覧・選択状態を取得
 */
export function getStoredBreakthroughPromptData(): StoredBreakthroughPromptData {
  const defaultPrompt = createDefaultBreakthroughPrompt();

  if (typeof window === 'undefined') {
    return {
      version: 1,
      activePromptId: defaultPrompt.id,
      prompts: [defaultPrompt],
    };
  }

  try {
    const raw = localStorage.getItem(BREAKTHROUGH_PROMPT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.prompts) && parsed.prompts.length > 0) {
        // Ensure default prompt is present
        const hasDefault = parsed.prompts.some(
          (p: any) => p.id === DEFAULT_BREAKTHROUGH_PROMPT_ID || p.isDefault
        );
        const basePrompts: BreakthroughCustomPrompt[] = hasDefault
          ? parsed.prompts
          : [defaultPrompt, ...parsed.prompts];

        // 標準プロンプトの移行：シード時のまま未編集（作成・更新日時が初期値で一致し、
        // 旧版の特徴文言を含み、新版の文言を含まない）場合のみ、新しい標準テンプレートへ
        // 自動で置き換える。ユーザーが編集したプロンプトには一切触れない。旧本文は履歴に残す。
        const prompts: BreakthroughCustomPrompt[] = basePrompts.map((p) => {
          const isExactPreviousDefault =
            p.id === DEFAULT_BREAKTHROUGH_PROMPT_ID &&
            typeof p.content === 'string' &&
            p.content.trim() === PREVIOUS_DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE.trim();
          const isSeededUntouchedDefault =
            p.id === DEFAULT_BREAKTHROUGH_PROMPT_ID &&
            p.createdAt === '2026-01-01T00:00:00.000Z' &&
            p.updatedAt === p.createdAt &&
            typeof p.content === 'string' &&
            p.content.includes('5大セクション構成で出力してください') &&
            !p.content.includes('分量と密度のルール');
          if (!isExactPreviousDefault && !isSeededUntouchedDefault) return p;
          const now = new Date().toISOString();
          return {
            ...p,
            content: DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE,
            description: defaultPrompt.description,
            updatedAt: now,
            history: [
              ...(p.history || []),
              {
                id: `hist_${Date.now()}_migration`,
                timestamp: now,
                name: p.name,
                content: p.content,
                memo: '標準プロンプト改訂に伴う自動移行（旧本文を保持）',
                origin: 'システム標準（旧版）',
              },
            ].slice(-10),
          };
        });

        const activeId = prompts.some((p) => p.id === parsed.activePromptId)
          ? parsed.activePromptId
          : prompts[0].id;

        return {
          version: 1,
          activePromptId: activeId,
          prompts,
        };
      }
    }
  } catch (err) {
    console.warn('[breakthroughPromptStorage] Failed to parse stored prompts:', err);
  }

  return {
    version: 1,
    activePromptId: defaultPrompt.id,
    prompts: [defaultPrompt],
  };
}

/**
 * ローカルストレージへ保存し、イベントを通知
 */
export function saveStoredBreakthroughPromptData(data: StoredBreakthroughPromptData): void {
  if (typeof window === 'undefined') return;

  try {
    // Ensure default prompt is never lost
    const hasDefault = data.prompts.some(
      (p) => p.id === DEFAULT_BREAKTHROUGH_PROMPT_ID || p.isDefault
    );
    const finalPrompts = hasDefault
      ? data.prompts
      : [createDefaultBreakthroughPrompt(), ...data.prompts];

    const activeId = finalPrompts.some((p) => p.id === data.activePromptId)
      ? data.activePromptId
      : finalPrompts[0].id;

    const payload: StoredBreakthroughPromptData = {
      version: 1,
      activePromptId: activeId,
      prompts: finalPrompts,
    };

    localStorage.setItem(BREAKTHROUGH_PROMPT_STORAGE_KEY, JSON.stringify(payload));
    window.dispatchEvent(
      new CustomEvent(BREAKTHROUGH_PROMPT_UPDATED_EVENT, { detail: payload })
    );
  } catch (err) {
    console.error('[breakthroughPromptStorage] Failed to save prompts:', err);
    throw err;
  }
}

/**
 * 現在アクティブなプロンプトを取得
 */
export function getActiveBreakthroughPrompt(): BreakthroughCustomPrompt {
  const data = getStoredBreakthroughPromptData();
  const found = data.prompts.find((p) => p.id === data.activePromptId);
  return found || data.prompts[0] || createDefaultBreakthroughPrompt();
}

/**
 * アクティブなプロンプトIDを切り替え
 */
export function setActiveBreakthroughPromptId(id: string): StoredBreakthroughPromptData {
  const data = getStoredBreakthroughPromptData();
  const exists = data.prompts.some((p) => p.id === id);
  if (!exists) return data;

  const updated: StoredBreakthroughPromptData = {
    ...data,
    activePromptId: id,
  };
  saveStoredBreakthroughPromptData(updated);
  return updated;
}

/**
 * 新規プロンプト作成
 */
export function createBreakthroughPrompt(
  name = '新規プロンプト',
  content = DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE,
  memo = '',
  origin = '手動作成'
): BreakthroughCustomPrompt {
  const data = getStoredBreakthroughPromptData();
  const now = new Date().toISOString();
  const newPrompt: BreakthroughCustomPrompt = {
    id: `prompt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || '新規プロンプト',
    content,
    createdAt: now,
    updatedAt: now,
    isDefault: false,
    origin,
    memo,
    history: [],
  };

  const updated: StoredBreakthroughPromptData = {
    ...data,
    activePromptId: newPrompt.id,
    prompts: [...data.prompts, newPrompt],
  };

  saveStoredBreakthroughPromptData(updated);
  return newPrompt;
}

/**
 * プロンプト複製
 */
export function duplicateBreakthroughPrompt(id: string, customName?: string): BreakthroughCustomPrompt {
  const data = getStoredBreakthroughPromptData();
  const target = data.prompts.find((p) => p.id === id) || data.prompts[0];
  const now = new Date().toISOString();

  const copyName = customName?.trim() || `${target.name} (コピー)`;
  const newPrompt: BreakthroughCustomPrompt = {
    id: `prompt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: copyName,
    description: target.description,
    content: target.content,
    createdAt: now,
    updatedAt: now,
    isDefault: false,
    origin: `${target.name} から複製`,
    memo: target.memo || '',
    history: [
      {
        id: `hist_${Date.now()}_init`,
        timestamp: now,
        name: target.name,
        content: target.content,
        memo: `複製元 (${target.name})`,
        origin: target.origin,
      },
    ],
  };

  const updated: StoredBreakthroughPromptData = {
    ...data,
    activePromptId: newPrompt.id,
    prompts: [...data.prompts, newPrompt],
  };

  saveStoredBreakthroughPromptData(updated);
  return newPrompt;
}

/**
 * プロンプト更新（履歴を保持）
 */
export function updateBreakthroughPrompt(
  id: string,
  updates: Partial<Omit<BreakthroughCustomPrompt, 'id' | 'createdAt'>>,
  recordHistory = true
): BreakthroughCustomPrompt {
  const data = getStoredBreakthroughPromptData();
  const index = data.prompts.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new Error(`プロンプトが見つかりません: ${id}`);
  }

  const current = data.prompts[index];
  const now = new Date().toISOString();

  let nextHistory = current.history ? [...current.history] : [];
  if (recordHistory && (updates.content !== undefined || updates.name !== undefined)) {
    // Only record history if content or name actually changed
    if (
      (updates.content && updates.content !== current.content) ||
      (updates.name && updates.name !== current.name)
    ) {
      const historyItem: BreakthroughPromptHistoryItem = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: current.updatedAt || now,
        name: current.name,
        content: current.content,
        memo: current.memo,
        origin: current.origin,
      };
      // Keep up to 10 latest snapshots
      nextHistory = [historyItem, ...nextHistory].slice(0, 10);
    }
  }

  const updatedPrompt: BreakthroughCustomPrompt = {
    ...current,
    ...updates,
    history: nextHistory,
    updatedAt: now,
  };

  const updatedPrompts = [...data.prompts];
  updatedPrompts[index] = updatedPrompt;

  saveStoredBreakthroughPromptData({
    ...data,
    prompts: updatedPrompts,
  });

  return updatedPrompt;
}

/**
 * 外部AI（ChatGPT・Muse等）で改善されたプロンプトを安全に取り込む
 */
export interface ImportImprovedBreakthroughPromptParams {
  originalPromptId?: string;
  name: string;
  content: string;
  origin?: string; // e.g. "ChatGPT", "Muse", "Claude"
  memo?: string;
  asNewPrompt?: boolean; // true: 新規プロンプトとして保存 (推奨), false: 元プロンプトに上書き (旧版を履歴へ退避)
}

export function importImprovedBreakthroughPrompt(
  params: ImportImprovedBreakthroughPromptParams
): BreakthroughCustomPrompt {
  const {
    originalPromptId,
    name,
    content,
    origin = 'ChatGPTによる改善',
    memo = '',
    asNewPrompt = true,
  } = params;

  const data = getStoredBreakthroughPromptData();
  const now = new Date().toISOString();
  const trimmedContent = content.trim();

  if (!trimmedContent) {
    throw new Error('取り込むプロンプト本文が空です');
  }

  if (asNewPrompt || !originalPromptId) {
    // 新規プロンプトとして保存（元のプロンプトは一切破壊しない安全策）
    const newPrompt: BreakthroughCustomPrompt = {
      id: `prompt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim() || `[AI改善版] プロンプト`,
      content: trimmedContent,
      createdAt: now,
      updatedAt: now,
      isDefault: false,
      origin,
      memo,
      history: originalPromptId
        ? [
            {
              id: `hist_${Date.now()}_source`,
              timestamp: now,
              name: `派生元: ${data.prompts.find((p) => p.id === originalPromptId)?.name || '元のプロンプト'}`,
              content: data.prompts.find((p) => p.id === originalPromptId)?.content || '',
              memo: '改善前の元プロンプト',
              origin: '改善元プロンプト',
            },
          ]
        : [],
    };

    saveStoredBreakthroughPromptData({
      ...data,
      activePromptId: newPrompt.id,
      prompts: [...data.prompts, newPrompt],
    });

    return newPrompt;
  } else {
    // 既存プロンプトを上書き（旧バージョンはhistoryに自動退避）
    return updateBreakthroughPrompt(
      originalPromptId,
      {
        name: name.trim() || data.prompts.find((p) => p.id === originalPromptId)?.name || 'プロンプト',
        content: trimmedContent,
        origin,
        memo,
      },
      true
    );
  }
}

/**
 * 過去の履歴バージョンから復元
 */
export function restorePromptFromHistory(
  promptId: string,
  historyItemId: string
): BreakthroughCustomPrompt {
  const data = getStoredBreakthroughPromptData();
  const target = data.prompts.find((p) => p.id === promptId);
  if (!target) {
    throw new Error(`プロンプトが見つかりません: ${promptId}`);
  }

  const hist = target.history?.find((h) => h.id === historyItemId);
  if (!hist) {
    throw new Error(`指定された履歴が見つかりません: ${historyItemId}`);
  }

  // Restore content & name, while pushing current to history
  return updateBreakthroughPrompt(
    promptId,
    {
      name: hist.name,
      content: hist.content,
      memo: `履歴(${new Date(hist.timestamp).toLocaleDateString('ja-JP')})から復元`,
    },
    true
  );
}

/**
 * プロンプト削除（標準プロンプトは削除不可）
 */
export function deleteBreakthroughPrompt(id: string): boolean {
  const data = getStoredBreakthroughPromptData();
  const target = data.prompts.find((p) => p.id === id);
  if (!target) return false;

  if (target.isDefault || target.id === DEFAULT_BREAKTHROUGH_PROMPT_ID) {
    throw new Error('標準プロンプトは削除できません');
  }

  const remaining = data.prompts.filter((p) => p.id !== id);
  const nextActiveId =
    data.activePromptId === id ? remaining[0]?.id || DEFAULT_BREAKTHROUGH_PROMPT_ID : data.activePromptId;

  saveStoredBreakthroughPromptData({
    ...data,
    activePromptId: nextActiveId,
    prompts: remaining,
  });

  return true;
}

/**
 * 標準プロンプトを初期値に復元
 */
export function resetBreakthroughPromptToDefault(id = DEFAULT_BREAKTHROUGH_PROMPT_ID): BreakthroughCustomPrompt {
  const data = getStoredBreakthroughPromptData();
  const index = data.prompts.findIndex((p) => p.id === id || p.isDefault);

  const restored = createDefaultBreakthroughPrompt();
  if (index !== -1) {
    restored.id = data.prompts[index].id;
    restored.createdAt = data.prompts[index].createdAt;
    restored.history = data.prompts[index].history || [];
    const updatedPrompts = [...data.prompts];
    updatedPrompts[index] = restored;
    saveStoredBreakthroughPromptData({
      ...data,
      prompts: updatedPrompts,
    });
  } else {
    saveStoredBreakthroughPromptData({
      ...data,
      prompts: [restored, ...data.prompts],
    });
  }

  return restored;
}

/**
 * 外部AI（ChatGPT・Muse等）にプロンプト改善を依頼するための統合プロンプト文を生成
 * ※重要：問題データベースの実データは一切含めず、プロンプト自体の改善に集中させる
 */
export function generateAiImprovementRequestText(params: {
  prompt: BreakthroughCustomPrompt;
  mode?: BreakthroughAnalysisMode;
  axes?: BreakthroughClassificationAxis[];
  keyword?: string;
}): string {
  const { prompt, mode = 'theme', axes = ['technique', 'thought_process'], keyword = '' } = params;
  const isTheme = mode === 'theme';
  const cleanKeyword = keyword.trim();

  const selectedAxesText = axes.length > 0
    ? axes.map((a) => BREAKTHROUGH_AXIS_LABELS[a] || a).join('\n   - ')
    : '技法別・思考過程別';

  return `あなたは大学入試理科（化学・生物・物理・地学）の超一流ストラテジストおよびプロンプトエンジニアリングの専門家です。

以下の依頼内容を精読し、指定された【本番戦略＆抽象化メタ解法 体系化チートシート】のプロンプトを、さらに鋭く実戦的で高品質な分析ができるように全面的にブラッシュアップしてください。

================================================================================
【1. 改善目的と対象タスク】
・対象タスク: 本番戦略＆抽象化メタ解法 体系化チートシート (breakthrough_summary)
・目的: 受験生が登録した大学入試理科の問題群（データ軽量化のため模範解答の全計算は省略され、問題文・突破口・脳内実況・別解・メタ解法ルールの思考コア5項目に凝縮）を元に、「入試本番で問題を見た瞬間に何に着目し、どの解法を選択し、手詰まり時にどう切り替えるか」を体系化した実戦的チートシートを出力すること。

================================================================================
【2. 現在の運用状況・設定パラメータ】
・現在の分析モード: ${
    isTheme
      ? cleanKeyword
        ? `検索テーマ攻略型（中心テーマ: 「${cleanKeyword}」）`
        : '検索テーマ攻略型（中心テーマ自動特定）'
      : '問題群から技法体系を発掘する型（技法体系発掘型）'
  }
・重視する分類軸:
   - ${selectedAxesText}
・プロンプト名: ${prompt.name}
${prompt.memo ? `・現在の狙い・メモ: ${prompt.memo}\n` : ''}

================================================================================
【3. 今回の改善で強化してほしい観点（改善依頼ポイント）】
以下の観点から、プロンプトの指示文・要求基準・セクション構成をよりシャープに改良してください：
1. 【突破口（初手）の発動トリガーの解像度向上】:
   問題文のどのキーワード・図表形状（例: 完全に反応した、対照実験、軸の向き、単位の指定など）が合図になるかを、曖昧な一般論ではなく受験生が瞬時に識別できる具体的水準で記述させる指示の強化。
2. 【If-Thenルールの普遍化と初見問題への転用性】:
   その問題だけにしか使えない対症療法ではなく、未知の難問にも即座に適用できる普遍的な「もしAの状況ならBを実行せよ」という思考フレームワークを抽出させること。
3. 【本番判断フローにおける分岐判断と泥沼化回避】:
   計算爆発や手詰まりが起きたときの「見切り基準」と「別方針へのシフト判断（プランBへの切替）」を明確にフローチャート化させること。
4. 【階層構造（経験則ノートの下位階層）の維持・強化】:
   上段＝経験則ノート文法の1行ルール、下段＝その下にぶら下がる詳細（前処理・落とし穴・使い分け）という2層構造を崩さず、上段だけでもノートとして読める密度を保たせること。共通の悪手は①の「共通」グループに置かせ、独立したチェックリストにしないこと。

================================================================================
【4. 絶対に遵守すべき制約事項（プロンプト内に維持すること）】
1. 【模範解答の全計算・長大な解答全文を再展開させない】:
   データ軽量化と密度向上のため、長大な解答全文の記述は禁止し、着眼・判断・急所・落とし穴に集中させる設計を厳格に維持すること。
2. 【動的プレースホルダーを維持すること】:
   Webアプリ側で実行時に動的設定を注入するため、以下のプレースホルダーを必ず含めてください：
   - {{ANALYSIS_CONFIG}} : 実行時の分析モードや指定分類軸の動的挿入位置
   - {{COUNT}} : 対象問題数の動的挿入位置
   - {{HEADER_LINE}} : チートシートのヘッダーメタ情報
   - {{AXES_SHORT}} : 選択された分類軸の略称
3. 【登録問題由来 vs AI補足の厳格な区分】:
   登録データに基づく知見には【登録問題由来: No.X】、AIの理科の知見で体系を補完した箇所には【AI補足】と明記させ、データの信頼性を担保するルールを維持すること。
4. 【4大評価基準の維持】:
   出現頻度だけでなく、【突破力】【汎用性】【判断価値】【接続性】の4大基準で重み付けさせるルールを維持すること。
5. 【階層と分量の維持】:
   経験則ノートの下位階層という2層構造（上段1行ルール＋下段詳細）と、全体約3,000字目安・出典は代表1件のみという密度ルールを維持すること。

================================================================================
【5. 返答形式の指示（重要）】
改善後のプロンプト本文のみ（Markdown形式）を出力してください。
余計な挨拶や解説文は省き、Webアプリのプロンプトエディタにそのまま貼り付けて即座に保存・実行できる完成形テキストのみを返答してください。

================================================================================
【6. 現在のプロンプト本文（ここから改善してください）】

\`\`\`markdown
${prompt.content}
\`\`\``;
}

/**
 * 動的設定情報ブロックを生成
 */
export function generateBreakthroughDynamicConfigSection(params: {
  count: number | string;
  mode?: BreakthroughAnalysisMode;
  axes?: BreakthroughClassificationAxis[];
  keyword?: string;
}): {
  analysisConfigText: string;
  headerLine: string;
  axesShort: string;
} {
  const { count, mode = 'theme', axes = ['technique', 'thought_process'], keyword = '' } = params;
  const isThemeMode = mode === 'theme';
  const cleanKeyword = keyword.trim();
  const countStr = String(count);

  const selectedAxesText = axes.length > 0
    ? axes.map((a, i) => `   (${i + 1}) ${BREAKTHROUGH_AXIS_LABELS[a] || a}`).join('\n')
    : '   - 技法別および思考過程別';

  const axesShort = axes.length > 0
    ? axes.map((a) => BREAKTHROUGH_AXIS_SHORT_LABELS[a] || a).join('・')
    : '技法別・思考過程別';

  const modeInstruction = isThemeMode
    ? cleanKeyword
      ? `【分析モード A：検索テーマ攻略型（中心テーマ: 「${cleanKeyword}」）】
- 今回の分析は、検索テーマ「${cleanKeyword}」を中心軸とし、登録された問題群（全${countStr}問）から、このテーマに関する技法・着眼点・前処理・判断基準・周辺技法との接続を入試本番で使える形に徹底体系化することです。
- 「${cleanKeyword}」がどのような問題文や数式形状で発動されるか、発動前の下準備（前処理・同値変形）、主技法の実行、および「${cleanKeyword}」が手詰まりになったときの別解へのシフト基準を網羅してください。
- テーマに関連する周辺技法や派生技法についても、主テーマとの接続関係を明確にして整理してください。`
      : `【分析モード A：検索テーマ攻略型（中心テーマ自動特定）】
- 今回の分析は、提供された問題群（全${countStr}問）に共通する主要テーマ・最頻出技法をAIが自律特定し、そのテーマを中心に周辺技法・前処理・別解シフト・判断基準を入試本番で使える形に徹底体系化することです。`
    : `【分析モード B：問題群から技法体系を発掘する型】
- 今回の分析は、提供された問題群（全${countStr}問）全体を俯瞰し、特定大学や単一分野の枠を超えて、背後に潜む技法体系・反復構造・共通の理科の仕組み（反応・現象・実験・図表の読み方）を発掘・体系化することです。科目別に、化学は反応・物質量・単位・有効数字、生物は図・用語・実験の対照、物理は法則の適用条件・図・保存量、地学は図表の読み順・軸を分けて扱うこと。
- 各問題の思考コアから、異なる問題間で共通する思考パス（着眼点 → 前処理 → 評価・変形 → 主技法 → 結論）を抽出し、初見の入試難問に立ち向かう普遍的武器として構造化してください。`;

  const analysisConfigText = `${modeInstruction}

【指定された分析・分類軸】:
${selectedAxesText}
※上記で指定された分類軸を重視し、体系図や実戦攻略の構成に反映してください。`;

  const headerLine = isThemeMode && cleanKeyword
    ? `> 🎯 攻略テーマ: 【${cleanKeyword}】 | 分析モード: 検索テーマ攻略型 | 対象問題数: ${countStr}問\n`
    : `> 🎯 分析モード: ${isThemeMode ? '検索テーマ攻略型' : '問題群から技法体系を発掘する型（技法体系発掘型）'} | 対象問題数: ${countStr}問\n`;

  return {
    analysisConfigText,
    headerLine,
    axesShort,
  };
}

/**
 * ユーザーが保存したプロンプト本文に、動的な分析設定（モード・キーワード・分類軸・問題数）を合成する
 */
export function assembleBreakthroughSystemPrompt(
  promptTemplate: string,
  params: {
    count: number | string;
    mode?: BreakthroughAnalysisMode;
    axes?: BreakthroughClassificationAxis[];
    keyword?: string;
  }
): string {
  const { count } = params;
  const countStr = String(count);
  const { analysisConfigText, headerLine, axesShort } = generateBreakthroughDynamicConfigSection(params);

  let result = promptTemplate;

  // 1. Replace count placeholders
  result = result.replace(/{{COUNT}}/g, countStr);
  result = result.replace(/{COUNT}/g, countStr);

  // 2. Replace {{ANALYSIS_CONFIG}} if present
  if (result.includes('{{ANALYSIS_CONFIG}}')) {
    result = result.replace(/{{ANALYSIS_CONFIG}}/g, analysisConfigText);
  } else {
    // If the template doesn't have {{ANALYSIS_CONFIG}}, inject it prominently
    const injectBlock = `\n================================================================================\n【実行時の分析モードおよび指定分類軸（動的設定）】\n\n${analysisConfigText}\n================================================================================\n`;
    const purposeIndex = result.indexOf('【目的と分析モード】');
    if (purposeIndex !== -1) {
      const lineEnd = result.indexOf('\n', purposeIndex);
      result = result.slice(0, lineEnd + 1) + '\n' + analysisConfigText + '\n' + result.slice(lineEnd + 1);
    } else {
      // Append right after the introductory statement
      const introSplit = result.indexOf('================================================================================');
      if (introSplit !== -1) {
        result = result.slice(0, introSplit) + injectBlock + result.slice(introSplit);
      } else {
        result = injectBlock + '\n' + result;
      }
    }
  }

  // 3. Replace {{HEADER_LINE}}
  if (result.includes('{{HEADER_LINE}}')) {
    result = result.replace(/{{HEADER_LINE}}/g, headerLine.trim());
  }

  // 4. Replace {{AXES_SHORT}}
  if (result.includes('{{AXES_SHORT}}')) {
    result = result.replace(/{{AXES_SHORT}}/g, axesShort);
  }

  return result.trim();
}

